import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Receipt, FileStack, Plus, ChevronRight, Clock } from 'lucide-react';
import { formatDuration, formatTime, localDateKey, addDaysToKey, weekRange, minutesBetween } from '@/lib/datetime';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useEmployees, useWeeklyHoursByEmployee } from '@/hooks/useEmployees';
import { useJobSites } from '@/hooks/useJobSites';
import { useInvitations } from '@/hooks/useInvitations';
import { useTimesheets } from '@/hooks/useTimesheets';
import { useActiveWorkers } from '@/hooks/useActiveWorkers';
import { useCompany, useBidsEnabled } from '@/hooks/useCompany';
import { useEmployeeRates } from '@/hooks/useRates';
import { useBids } from '@/hooks/useBids';
import { useInspections } from '@/hooks/useInspections';
import { useOwnerDashboard } from '@/hooks/useOwnerDashboard';
import { useVehicleIssues, useVehicles, useVehicleServices, vehicleFlags } from '@/hooks/useVehicles';
import { Avatar } from '@/components/ui/widgets';
import { Button } from '@/components/ui/Button';
import { OnboardingChecklist, type OnboardingStep } from '@/components/OnboardingChecklist';
import { ScanReceiptModal } from '@/components/forms/ScanReceiptModal';

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0, minimumFractionDigits: n < 100 && n > 0 ? 2 : 0 })}`;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface Todo { key: string; tag: string; tone: 'red' | 'amber' | 'blue'; title: string; sub: string; to: string }
interface Upcoming { key: string; day: string; when: string; sort: string; title: string; to: string; tone: 'blue' | 'amber' | 'red' }

const TONE: Record<string, string> = {
  red: 'bg-red-100 text-red-700',
  amber: 'bg-amber-100 text-amber-800',
  blue: 'bg-blue-100 text-blue-700',
};
const BAR: Record<string, string> = { red: 'bg-red-500', amber: 'bg-amber-500', blue: 'bg-blue-500' };

export function OwnerDashboardPage() {
  const { profile } = useAuth();
  const { timezone, company: companyCtx } = useCompanyContext();
  const company = useCompany();
  const employees = useEmployees();
  const jobSites = useJobSites();
  const invitations = useInvitations();
  const submitted = useTimesheets(['submitted']);
  const weeklyHours = useWeeklyHoursByEmployee();
  const active = useActiveWorkers();
  const rates = useEmployeeRates();
  const bids = useBids();
  const bidsEnabled = useBidsEnabled();
  const inspections = useInspections();
  const dash = useOwnerDashboard(rates.data);
  const vehicles = useVehicles();
  const vehicleServices = useVehicleServices();
  const vehicleIssues = useVehicleIssues();
  const [scanOpen, setScanOpen] = useState(false);
  const [showAllTodos, setShowAllTodos] = useState(false);

  const companyWeekMinutes = Object.values(weeklyHours.data ?? {}).reduce((a, b) => a + b, 0);
  const pendingReviews = submitted.data?.length ?? 0;
  const missing = (active.data ?? []).filter((w) => w.status === 'missing_clockout');
  const otThresholdMin = (companyCtx.overtime_alert_hours ?? 40) * 60;
  const overtimeCount = Object.values(weeklyHours.data ?? {}).filter((m) => m > otThresholdMin).length;

  const steps: OnboardingStep[] = useMemo(() => {
    const hasDetails = Boolean(company.data?.address || company.data?.phone);
    const hasSite = (jobSites.data?.length ?? 0) > 0;
    const hasInvite =
      (invitations.data?.length ?? 0) > 0 || (employees.data?.length ?? 0) > 1;
    const hasShift =
      (active.data?.length ?? 0) > 0 || companyWeekMinutes > 0;
    return [
      {
        id: 'details',
        label: 'Add your company details',
        description: 'Set your address and phone so they appear on reports.',
        done: hasDetails,
        to: '/app/settings',
        cta: 'Add details',
      },
      {
        id: 'site',
        label: 'Create your first job site',
        description: 'Job sites are where your crew clocks in.',
        done: hasSite,
        to: '/app/job-sites',
        cta: 'Add job site',
      },
      {
        id: 'invite',
        label: 'Invite an employee',
        description: 'Send a secure invitation link to a crew member.',
        done: hasInvite,
        to: '/app/employees',
        cta: 'Invite',
      },
      {
        id: 'shift',
        label: 'Record the first shift',
        description: 'Once an employee clocks in, hours start rolling up here.',
        done: hasShift,
        to: '/app/timesheets?view=shifts',
        cta: 'View time',
      },
    ];
  }, [company.data, jobSites.data, invitations.data, employees.data, active.data, companyWeekMinutes]);

  const today = localDateKey(new Date(), timezone);
  const in14 = addDaysToKey(today, 30);
  const d = dash.data;
  const openBids = (bidsEnabled ? bids.data ?? [] : []).filter((b) => ['invited', 'estimating'].includes(b.status));
  const hasRates = (rates.data?.size ?? 0) > 0;
  const siteName = (id: string) => (jobSites.data ?? []).find((s) => s.id === id)?.name ?? 'Job site';

  const upcoming: Upcoming[] = useMemo(() => {
    const list: Upcoming[] = [];
    for (const i of inspections.data ?? []) {
      if (i.inspection_date < today || i.inspection_date > in14 || ['passed', 'failed', 'cancelled'].includes(i.status)) continue;
      list.push({ key: `i${i.id}`, day: i.inspection_date, sort: `${i.inspection_date} ${i.inspection_time ?? ''}`, tone: 'blue', to: '/app/inspections',
        when: new Date(`${i.inspection_date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + (i.inspection_time ? ` · ${i.inspection_time.slice(0, 5)}` : ''),
        title: `${i.type} inspection · ${siteName(i.job_site_id)}` });
    }
    for (const b of openBids) {
      for (const [at, label] of [[b.walkthrough_at, 'Walkthrough'], [b.due_at, 'Bid due']] as const) {
        if (!at) continue;
        const day = localDateKey(at, timezone);
        if (day < today || day > in14) continue;
        list.push({ key: `b${b.id}${label}`, day, sort: at, tone: label === 'Bid due' ? 'amber' : 'blue', to: `/app/bids/${b.id}`,
          when: new Date(at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: timezone }),
          title: `${label} · ${b.site.name}` });
      }
    }
    return list.sort((a, b) => a.sort.localeCompare(b.sort)).slice(0, 8);
  }, [inspections.data, openBids, today, in14, timezone]); // eslint-disable-line react-hooks/exhaustive-deps

  const todos: Todo[] = [];
  if (pendingReviews > 0) todos.push({ key: 'ts', tag: 'TS', tone: 'amber', title: `Approve ${pendingReviews} timesheet${pendingReviews === 1 ? '' : 's'}`, sub: 'Waiting for your review', to: '/app/timesheets' });
  if (missing.length > 0) todos.push({ key: 'mc', tag: '!', tone: 'red', title: `${missing.length} missed clock-out${missing.length === 1 ? '' : 's'}`, sub: missing.map((m) => m.entry.profile?.full_name).filter(Boolean).slice(0, 2).join(', '), to: '/app/timesheets?view=shifts&focus=missed' });
  if (overtimeCount > 0) todos.push({ key: 'ot', tag: 'OT', tone: 'amber', title: `${overtimeCount} over ${Math.round(otThresholdMin / 60)}h this week`, sub: 'Overtime', to: '/app/live-hours' });
  if ((d?.punchOpen ?? 0) > 0) {
    const worst = Object.entries(d!.sites).filter(([, s]) => s.punchOpen > 0).sort((a, b) => b[1].punchOpen - a[1].punchOpen)[0];
    todos.push({ key: 'p', tag: 'P', tone: 'red', title: `${d!.punchOpen} punch item${d!.punchOpen === 1 ? '' : 's'} open`, sub: worst ? siteName(worst[0]) : '', to: worst ? `/app/job-sites/${worst[0]}/punch` : '/app/job-sites' });
  }
  for (const b of openBids) {
    if (b.due_at && localDateKey(b.due_at, timezone) <= addDaysToKey(today, 14) && localDateKey(b.due_at, timezone) >= today) {
      todos.push({ key: `bid${b.id}`, tag: 'B', tone: 'blue', title: `Bid due ${new Date(b.due_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: timezone })}`, sub: b.site.name, to: `/app/bids/${b.id}` });
    }
  }
  for (const u of upcoming.filter((x) => x.key.startsWith('i'))) {
    const days = Math.round((Date.parse(u.sort.slice(0, 10)) - Date.parse(today)) / 86400000);
    const inDays = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    todos.push({ key: `t${u.key}`, tag: 'IN', tone: days <= 3 ? 'red' : 'blue', title: u.title, sub: `${u.when} · ${inDays}`, to: u.to });
  }

  for (const v of vehicles.data ?? []) {
    for (const f of vehicleFlags(v, vehicleServices.data ?? [], vehicleIssues.data ?? [])) {
      todos.push({ key: `v${v.id}${f.key}`, tag: 'V', tone: f.tone === 'green' ? 'blue' : f.tone, title: `${v.name}: ${f.text}`, sub: [v.plate, v.driver?.full_name].filter(Boolean).join(' · '), to: '/app/vehicles' });
    }
  }

  const sites = (jobSites.data ?? []).filter((s) => s.status === 'active' || s.status === 'planned' || (d?.sites[s.id]?.minutes ?? 0) > 0);
  const maxDay = Math.max(60, ...(d?.dayMinutes ?? [0]));
  const delta = d ? d.weekMinutes - d.lastWeekMinutes : 0;
  const weekMin = d?.weekMinutes ?? companyWeekMinutes;
  const todayIdx = Math.round((Date.parse(today) - Date.parse(weekRange(today).weekStart)) / 86400000);

  const big = [
    { label: 'Hours this week', value: formatDuration(weekMin), note: d ? `${delta >= 0 ? '+' : '−'}${formatDuration(Math.abs(delta))} vs last week` : '', good: delta >= 0, to: '/app/timesheets?view=shifts' },
    { label: 'Cost this week', value: money((d?.laborWeek ?? 0) + (d?.materialWeek ?? 0)), note: hasRates ? `labor ${money(d?.laborWeek ?? 0)} · material ${money(d?.materialWeek ?? 0)}` : `material ${money(d?.materialWeek ?? 0)} · set hourly rates for labor`, good: null, to: '/app/reports' },
    { label: 'Job sites', value: String(sites.length), note: openBids.length ? `${openBids.length} bid${openBids.length === 1 ? '' : 's'} in progress` : bidsEnabled ? 'no open bids' : 'in your company', good: null, to: '/app/job-sites' },
    { label: 'Punch open', value: String(d?.punchOpen ?? 0), note: `${d?.punchFixedWeek ?? 0} fixed this week`, good: (d?.punchFixedWeek ?? 0) > 0 ? true : null, to: '/app/job-sites' },
  ];

  const crewNow = (active.data ?? []).filter((w) => w.status !== 'missing_clockout').length;
  const crewTotal = (employees.data ?? []).filter((m) => m.role !== 'owner' && m.status === 'active').length;
  const DOT: Record<string, string> = { red: 'bg-red-600', amber: 'bg-amber-500', blue: 'bg-blue-600' };
  const shownTodos = showAllTodos ? todos : todos.slice(0, 3);
  const setupLeft = steps.some((x) => !x.done) && !(company.isLoading || jobSites.isLoading || invitations.isLoading || employees.isLoading || active.isLoading || weeklyHours.isLoading);

  return (
    <div className="space-y-5">
      {/* ---------------- phone layout ---------------- */}
      <div className="space-y-4 lg:hidden">
        <div>
          <p className="text-sm text-ink-muted">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: timezone })}</p>
          <h1 className="mt-0.5 text-[26px] font-extrabold tracking-tight text-ink">Hi {(profile?.full_name ?? '').split(' ')[0] || 'there'}</h1>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Link to="/app/live-hours" className="rounded-[20px] bg-navy-900 p-4 text-white">
            <p className="text-[13px] text-navy-300">On site now</p>
            <p className="mt-1 text-[30px] font-extrabold leading-tight tabular-nums">{crewNow}{crewTotal > 0 && <span className="ml-1 text-[15px] font-semibold text-navy-300">of {crewTotal}</span>}</p>
          </Link>
          {big.filter((b) => b.label !== 'Job sites').map((b) => (
            <Link key={b.label} to={b.to} className="rounded-[20px] bg-white p-4">
              <p className="text-[13px] text-ink-muted">{b.label}</p>
              <p className="mt-1 text-[30px] font-extrabold leading-tight tabular-nums text-ink">{dash.isLoading ? '…' : b.value}</p>
            </Link>
          ))}
        </div>

        <section className="rounded-[22px] bg-white px-4 py-1.5">
          <div className="flex items-center justify-between pb-1.5 pt-3">
            <h2 className="text-[17px] font-bold text-ink">Needs you</h2>
            {todos.length > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">{todos.length}</span>}
          </div>
          {todos.length === 0 && <p className="border-t border-navy-50 py-4 text-sm text-ink-muted">You're all caught up.</p>}
          {shownTodos.map((t) => (
            <Link key={t.key} to={t.to} className="flex items-center gap-3 border-t border-navy-50 py-3 active:bg-navy-50/50">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${DOT[t.tone]}`} />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words text-[15px] font-semibold text-ink">{t.title}</span>
                {t.sub && <span className="block truncate text-[13px] text-ink-muted">{t.sub}</span>}
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" />
            </Link>
          ))}
          {todos.length > 3 && (
            <button type="button" onClick={() => setShowAllTodos((v) => !v)} className="block w-full border-t border-navy-50 py-3 text-center text-sm font-semibold text-blue-700">
              {showAllTodos ? 'Show less' : `See all ${todos.length}`}
            </button>
          )}
        </section>

        <div className="flex gap-2">
          <button type="button" onClick={() => setScanOpen(true)} className="h-[46px] flex-1 rounded-2xl bg-volt-500 text-sm font-bold text-navy-900">Scan receipt</button>
          {bidsEnabled && <Link to="/app/bids" className="grid h-[46px] flex-1 place-items-center rounded-2xl bg-white text-sm font-semibold text-navy-900">New bid</Link>}
          <Link to="/app/job-sites" className="grid h-[46px] flex-1 place-items-center rounded-2xl bg-white text-sm font-semibold text-navy-900">Job site</Link>
        </div>

        {sites.length > 0 && (
          <section className="rounded-[22px] bg-white px-4 py-1.5">
            <div className="flex items-center justify-between pb-1.5 pt-3">
              <h2 className="text-[17px] font-bold text-ink">Job sites</h2>
              <Link to="/app/job-sites" className="text-sm font-semibold text-blue-700">All</Link>
            </div>
            {sites.slice(0, 5).map((x) => {
              const w = d?.sites[x.id];
              return (
                <Link key={x.id} to={`/app/job-sites/${x.id}`} className="flex items-center justify-between gap-3 border-t border-navy-50 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold text-ink">{x.name}</span>
                    <span className="block truncate text-[13px] text-ink-muted">{w?.crewNow ?? 0} on site · {w?.punchOpen ?? 0} punch open</span>
                  </span>
                  <span className="shrink-0 text-[15px] font-bold tabular-nums text-ink">{formatDuration(w?.minutes ?? 0)}</span>
                </Link>
              );
            })}
          </section>
        )}

        {setupLeft && <OnboardingChecklist steps={steps} />}
      </div>

      {/* ---------------- desktop layout ---------------- */}
      <div className="hidden space-y-5 lg:block">
      <section className="rounded-2xl bg-navy-900 px-5 py-6 text-white sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-navy-300">{companyCtx.name} · {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: timezone })}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Hi {(profile?.full_name ?? '').split(' ')[0] || 'there'}, here is your company today</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setScanOpen(true)} className="flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-sm font-semibold hover:bg-white/10">
              <Receipt className="h-4 w-4" /> Scan receipt
            </button>
            {bidsEnabled && (
              <Link to="/app/bids" className="flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-sm font-semibold hover:bg-white/10">
                <FileStack className="h-4 w-4" /> New bid
              </Link>
            )}
            <Link to="/app/job-sites" className="flex h-10 items-center gap-2 rounded-xl bg-volt-500 px-4 text-sm font-bold text-navy-900 hover:bg-volt-400">
              <Plus className="h-4 w-4" /> Job site
            </Link>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-5 lg:grid-cols-4">
          {big.map((b) => (
            <Link key={b.label} to={b.to} className="group">
              <p className="text-xs font-semibold uppercase tracking-wider text-navy-300">{b.label}</p>
              <p className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums group-hover:text-volt-400">{dash.isLoading ? '…' : b.value}</p>
              <p className={`text-xs ${b.good === true ? 'text-emerald-300' : b.good === false ? 'text-red-300' : 'text-navy-300'}`}>{b.note}</p>
            </Link>
          ))}
        </div>
      </section>

      {!(company.isLoading || jobSites.isLoading || invitations.isLoading || employees.isLoading || active.isLoading || weeklyHours.isLoading) && <OnboardingChecklist steps={steps} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(230px,1fr)_minmax(0,2.4fr)_minmax(260px,1fr)]">
        <section className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="font-semibold text-ink">To do</h2>
            {todos.length > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{todos.length}</span>}
          </div>
          {todos.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">You're all caught up.</p>
          ) : (
            <ul>
              {todos.map((t) => (
                <li key={t.key}>
                  <Link to={t.to} className="flex items-center gap-3 border-t border-navy-50 px-1 py-3 hover:bg-navy-50/50">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${TONE[t.tone]}`}>{t.tag}</span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words text-sm font-semibold text-ink">{t.title}</span>
                      {t.sub && <span className="block truncate text-xs text-ink-muted">{t.sub}</span>}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="min-w-0 rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold text-ink">Job sites this week</h2>
            <Link to="/app/job-sites" className="text-sm font-medium text-navy-700 hover:text-ink">All job sites</Link>
          </div>
          {sites.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-muted">No active job sites yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[460px] text-sm">
                <thead>
                  <tr className="whitespace-nowrap text-left text-[11px] uppercase tracking-wide text-ink-muted">
                    <th className="px-2 py-2 font-semibold">Job site</th>
                    <th className="px-2 py-2 font-semibold">Crew now</th>
                    <th className="px-2 py-2 text-right font-semibold">Hours</th>
                    <th className="px-2 py-2 text-right font-semibold">Material</th>
                    <th className="px-2 py-2 text-right font-semibold">Punch</th>
                    <th className="px-2 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {sites.map((s) => {
                    const w = d?.sites[s.id];
                    return (
                      <tr key={s.id} className="border-t border-navy-50">
                        <td className="px-2 py-3">
                          <Link to={`/app/job-sites/${s.id}`} className="font-semibold text-ink hover:underline">{s.name}</Link>
                          <span className="block max-w-[220px] truncate text-xs text-ink-muted">{s.client_name || s.address || s.status}</span>
                        </td>
                        <td className="px-2 py-3">
                          <span className="flex items-center gap-1.5">
                            <span className={`h-2 w-2 rounded-full ${(w?.crewNow ?? 0) > 0 ? 'bg-emerald-500' : 'bg-navy-200'}`} />
                            {w?.crewNow ?? 0}
                          </span>
                        </td>
                        <td className="px-2 py-3 text-right font-semibold tabular-nums">{formatDuration(w?.minutes ?? 0)}</td>
                        <td className="px-2 py-3 text-right font-semibold tabular-nums">{money(w?.material ?? 0)}</td>
                        <td className={`px-2 py-3 text-right font-semibold tabular-nums ${(w?.punchOpen ?? 0) > 0 ? 'text-red-600' : ''}`}>{w?.punchOpen ?? 0}</td>
                        <td className="px-2 py-3 text-right">
                          <Link to={`/app/job-sites/${s.id}/plans`} className="text-xs font-semibold text-navy-700 hover:underline">Plans</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {openBids.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {openBids.slice(0, 2).map((b) => (
                <Link key={b.id} to={`/app/bids/${b.id}`} className="rounded-xl bg-navy-50/70 px-3 py-2.5 hover:bg-navy-50">
                  <span className="block text-xs font-semibold text-ink-muted">Bid in progress</span>
                  <span className="block truncate text-sm font-semibold text-ink">
                    {b.site.name}{b.due_at ? ` · due ${new Date(b.due_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: timezone })}` : ''}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
          <h2 className="mb-3 font-semibold text-ink">This week</h2>
          <div className="grid grid-cols-7 gap-1.5">
            {DAYS.map((day, i) => {
              const m = d?.dayMinutes[i] ?? 0;
              return (
                <div key={day} className={`flex flex-col items-center rounded-lg px-0.5 pb-1.5 pt-2 ${i === todayIdx ? 'bg-volt-300/40' : 'bg-navy-50/60'}`}>
                  <span className="text-[10px] font-semibold text-ink-muted">{day}</span>
                  <div className="mt-1 flex h-14 w-full items-end justify-center">
                    <div className={`w-3 rounded-t ${i === todayIdx ? 'bg-volt-500' : 'bg-navy-600'}`} style={{ height: `${Math.max(m > 0 ? 6 : 2, (m / maxDay) * 56)}px` }} />
                  </div>
                  <span className="mt-1 text-[10px] font-semibold tabular-nums text-ink">{m ? `${Math.round(m / 60)}h` : ''}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-3">
            {upcoming.length === 0 ? (
              <p className="border-t border-navy-50 py-3 text-sm text-ink-muted">Nothing scheduled in the next 30 days.</p>
            ) : (() => {
              // Only this week's dates sit under "This week"; later ones get their own "Upcoming" list.
              const weekEnd = weekRange(today).weekEnd;
              const thisWeek = upcoming.filter((u) => u.day <= weekEnd);
              const later = upcoming.filter((u) => u.day > weekEnd);
              const row = (u: Upcoming) => (
                <Link key={u.key} to={u.to} className="flex gap-2.5 border-t border-navy-50 py-2.5 hover:bg-navy-50/50">
                  <span className={`w-1 shrink-0 rounded-full ${BAR[u.tone]}`} />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-ink-muted">{u.when}</span>
                    <span className="line-clamp-2 break-words text-sm font-semibold text-ink">{u.title}</span>
                  </span>
                </Link>
              );
              return (
                <>
                  {thisWeek.length === 0
                    ? <p className="border-t border-navy-50 py-3 text-sm text-ink-muted">Nothing scheduled for the rest of this week.</p>
                    : thisWeek.map(row)}
                  {later.length > 0 && (
                    <>
                      <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">Upcoming</h3>
                      {later.map(row)}
                    </>
                  )}
                </>
              );
            })()}
          </div>

          <div className="mt-2 rounded-xl bg-navy-50/70 px-3 py-2.5">
            {(active.data?.length ?? 0) > 0 ? (
              <>
                <Link to="/app/live-hours" className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> {active.data!.length} on the clock
                </Link>
                <ul className="space-y-1.5">
                  {active.data!.slice(0, 4).map(({ entry }) => (
                    <li key={entry.id} className="flex items-center gap-2 text-sm">
                      <Avatar name={entry.profile?.full_name ?? '—'} id={entry.profile?.id} size="sm" />
                      <span className="min-w-0 flex-1 truncate">{entry.profile?.full_name} <span className="text-ink-muted">· {entry.job_site?.name ?? 'No site'}</span></span>
                      <span className="text-xs tabular-nums text-ink-muted">{formatDuration(minutesBetween(entry.clock_in, new Date()))}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-ink-muted">
                <Clock className="h-4 w-4" />
                Nobody on the clock{d?.lastOut ? ` · last out ${d.lastOut.name.split(' ')[0]}, ${formatTime(d.lastOut.at, timezone)}` : ''}
              </p>
            )}
          </div>
        </section>
      </div>

      <div className="flex justify-end">
        <Link to="/app/reports"><Button variant="ghost" size="sm">Export a report</Button></Link>
      </div>
      </div>

      <ScanReceiptModal open={scanOpen} onClose={() => setScanOpen(false)} />
    </div>
  );
}
