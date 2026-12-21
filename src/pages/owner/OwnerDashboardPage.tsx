import { useMemo, useState } from 'react';
import { localDateKey, addDaysToKey, weekRange } from '@/lib/datetime';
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
import { OnboardingChecklist, type OnboardingStep } from '@/components/OnboardingChecklist';
import { ScanReceiptModal } from '@/components/forms/ScanReceiptModal';
import { DesktopDashboard } from '@/components/dashboard/DesktopDashboard';
import { useGarageItems, isLow } from '@/hooks/useGarage';


interface Todo { key: string; tag: string; tone: 'red' | 'amber' | 'blue'; title: string; sub: string; to: string }
interface Upcoming { key: string; day: string; when: string; sort: string; title: string; to: string; tone: 'blue' | 'amber' | 'red' }


export function OwnerDashboardPage() {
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
  const garage = useGarageItems();
  const [scanOpen, setScanOpen] = useState(false);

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

  const low = (garage.data ?? []).filter(isLow);
  if (low.length > 0) todos.push({ key: 'ls', tag: 'LS', tone: 'amber', title: `Low stock on ${low.length} item${low.length === 1 ? '' : 's'}`, sub: low.slice(0, 2).map((i) => i.name).join(', '), to: '/app/garage' });

  for (const v of vehicles.data ?? []) {
    for (const f of vehicleFlags(v, vehicleServices.data ?? [], vehicleIssues.data ?? [])) {
      todos.push({ key: `v${v.id}${f.key}`, tag: 'V', tone: f.tone === 'green' ? 'blue' : f.tone, title: `${v.name}: ${f.text}`, sub: [v.plate, v.driver?.full_name].filter(Boolean).join(' · '), to: '/app/vehicles' });
    }
  }

  const todayIdx = Math.round((Date.parse(today) - Date.parse(weekRange(today).weekStart)) / 86400000);


  const setupLeft = steps.some((x) => !x.done) && !(company.isLoading || jobSites.isLoading || invitations.isLoading || employees.isLoading || active.isLoading || weeklyHours.isLoading);

  return (
    <div className="space-y-5">
      {/* ---------------- desktop layout ---------------- */}
      <div>
        <DesktopDashboard
          timezone={timezone}
          data={d}
          loading={dash.isLoading}
          active={active.data ?? []}
          crew={employees.data ?? []}
          jobSites={jobSites.data ?? []}
          todos={todos}
          hasRates={hasRates}
          bidsEnabled={bidsEnabled}
          todayIdx={todayIdx}
          onScan={() => setScanOpen(true)}
          onboarding={setupLeft ? <OnboardingChecklist steps={steps} /> : null}
        />
      </div>

      <ScanReceiptModal open={scanOpen} onClose={() => setScanOpen(false)} />
    </div>
  );
}
