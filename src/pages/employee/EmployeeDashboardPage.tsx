import { Link } from 'react-router-dom';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import { useBenderEnabled } from '@/hooks/useCompany';
import { useInspections } from '@/hooks/useInspections';
import { useVehicles, useVehicleServices, vehicleFlags } from '@/hooks/useVehicles';
import { Clock } from 'lucide-react';
import { formatDuration, formatDate, formatTime, minutesBetween, currentWeekStart } from '@/lib/datetime';
import { formatMoney } from '@/lib/money';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useTimeEntries } from '@/hooks/useTimeEntries';
import { useMyHoursSummary } from '@/hooks/useMyHoursSummary';
import { useMyTimesheets } from '@/hooks/useTimesheets';
import type { TimeEntryDetail } from '@/hooks/types';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState, SkeletonRows } from '@/components/ui/states';
import { useState } from 'react';
import { ClockCard } from './ClockCard';
import { EmployeeDesktopHome } from '@/components/dashboard/EmployeeDesktopHome';
import { useTimeMode } from '@/hooks/useCompany';
import { CorrectionRequestModal } from '@/components/forms/CorrectionRequestModal';
import { useCorrections } from '@/hooks/useCorrections';
import { AddHoursModal } from '@/components/forms/AddHoursModal';
import { EditMyEntryModal } from '@/components/forms/EditMyEntryModal';
import { useSchedule, fmtTime } from '@/hooks/useSchedule';

function Tile({ to, title, sub, warn }: { to: string; title: string; sub: string; warn?: boolean }) {
  return (
    <Link to={to} className="block rounded-[18px] bg-white p-4 transition-colors active:bg-navy-50">
      <b className="block text-base font-bold text-ink">{title}</b>
      <span className={`block truncate text-[13px] ${warn ? 'font-semibold text-amber-700' : 'text-ink-muted'}`}>{sub}</span>
    </Link>
  );
}

export function EmployeeDashboardPage() {
  const [showAddHours, setShowAddHours] = useState(false);
  const timeMode = useTimeMode();
  const [showCorrection, setShowCorrection] = useState(false);
  const myRequests = useCorrections();
  const [editing, setEditing] = useState<TimeEntryDetail | null>(null);
  const { profile } = useAuth();
  const { timezone, userId } = useCompanyContext();
  const summary = useMyHoursSummary();
  const recent = useTimeEntries({ employeeId: userId });
  const timesheets = useMyTimesheets();
  const sites = useMyAssignedSites();
  const benderEnabled = useBenderEnabled();
  const inspections = useInspections();
  const vehicles = useVehicles();
  const vehicleServices = useVehicleServices();

  const recentEntries = (recent.data ?? []).slice(0, 3);
  const fmt = (m: number | undefined) => (m != null ? formatDuration(m) : '—');
  const s = summary.data;
  const hasRate = s?.hourlyRate != null;

  // A timesheet row only exists once the employee has opened the submit
  // flow at least once, so "pending" can't just count existing rows — a
  // fully-worked, never-submitted current week must show up here too.
  const thisWeekStart = currentWeekStart(timezone);
  const thisWeekTimesheet = (timesheets.data ?? []).find((t) => t.week_start === thisWeekStart);
  const thisWeekSubmitted =
    thisWeekTimesheet?.status === 'submitted' || thisWeekTimesheet?.status === 'approved';
  const unsubmittedThisWeekMinutes = thisWeekSubmitted ? 0 : (s?.weekMinutes ?? 0);
  const otherPendingWeeks = (timesheets.data ?? []).filter(
    (t) => t.week_start !== thisWeekStart && (t.status === 'draft' || t.status === 'rejected'),
  ).length;
  const toSubmitValue =
    unsubmittedThisWeekMinutes > 0
      ? formatDuration(unsubmittedThisWeekMinutes)
      : otherPendingWeeks > 0
        ? `${otherPendingWeeks} week${otherPendingWeeks === 1 ? '' : 's'}`
        : '0m';

  const firstName = (profile?.full_name ?? '').split(' ')[0] || 'there';
  const hour = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: timezone }));
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const weekPct = Math.min(100, Math.round(((s?.weekMinutes ?? 0) / (40 * 60)) * 100));

  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
  // Today's schedule wins. Without one we still show a site, but say WHY it is shown
  // (last site you worked at / assigned site) and that nothing is scheduled today.
  const todaySchedule = useSchedule(todayKey, todayKey);
  const myToday = (todaySchedule.data ?? []).find((d) => d.crew.some((c) => c.user_id === userId));
  const lastSite = recent.data?.[0]?.job_site_id ?? null;
  const activeSites = (sites.data ?? []).filter((x) => x.status === 'active' || x.status === 'planned');
  const fallbackSite = activeSites.find((x) => x.id === lastSite) ?? activeSites[0] ?? (sites.data ?? []).find((x) => x.id === lastSite) ?? null;
  const scheduledSite = myToday
    ? (sites.data ?? []).find((x) => x.id === myToday.job_site_id) ?? (myToday.site ? { ...myToday.site, status: 'active' } : null)
    : null;
  const site = scheduledSite ?? fallbackSite;
  const siteLabel = scheduledSite
    ? `Today's shift · starts ${fmtTime(myToday!.start_time)}`
    : site && site.id === lastSite
      ? 'Last site you worked at'
      : 'Your assigned site';
  const nextInspection = site ? (inspections.data ?? [])
    .filter((i) => i.job_site_id === site.id && i.inspection_date >= todayKey && !['passed', 'failed', 'cancelled'].includes(i.status))
    .sort((a, b) => a.inspection_date.localeCompare(b.inspection_date))[0] : undefined;
  const myVan = (vehicles.data ?? []).find((v) => v.driver_id === userId);
  const vanFlag = myVan ? vehicleFlags(myVan, vehicleServices.data ?? [])[0] : undefined;

  return (
    <>
    <div className="hidden lg:block">
      <EmployeeDesktopHome
        firstName={firstName}
        timezone={timezone}
        todayMinutes={s?.todayMinutes ?? 0}
        mode={timeMode}
        site={site as Parameters<typeof EmployeeDesktopHome>[0]['site']}
        siteLabel={siteLabel}
        benderEnabled={benderEnabled}
        recent={recent.data ?? []}
        onAddHours={() => setShowAddHours(true)}
        onCorrection={() => setShowCorrection(true)}
        onEdit={setEditing}
        pendingRequests={(myRequests.data ?? []).filter((r) => r.status === 'pending').length}
      />
    </div>
    <div className="space-y-4 lg:hidden">
      {/* Greeting */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-ink-muted">{formatDate(new Date(), timezone)}</p>
          <h1 className="mt-0.5 text-[24px] font-extrabold leading-tight tracking-tight text-ink sm:text-[26px]">{hello}, {firstName}</h1>
        </div>
      </div>

      {/* Clock in / out with location */}
      {timeMode === 'clock' && <ClockCard />}
      {timeMode === 'clock' && (
        <div className="-mt-2 space-y-1 px-1 text-center">
          <button type="button" onClick={() => setShowCorrection(true)} className="text-sm font-semibold text-navy-700 underline underline-offset-2">
            Forgot to clock in or out?
          </button>
          {(myRequests.data ?? []).filter((r) => r.status === 'pending').length > 0 && (
            <p className="text-xs text-ink-subtle">Waiting for your manager: {(myRequests.data ?? []).filter((r) => r.status === 'pending').length} request(s)</p>
          )}
        </div>
      )}

      {/* Today */}
      <section className="space-y-3.5 rounded-[22px] bg-white p-[18px] shadow-[0_1px_2px_rgba(15,31,58,0.06),0_8px_24px_rgba(15,31,58,0.06)]">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[13px] font-semibold text-ink-muted">Today</p>
            <p className="mt-0.5 text-[34px] font-extrabold leading-none tracking-tight tabular-nums text-ink">
              {fmt(s?.todayMinutes)}
              {hasRate && <span className="ml-2 text-base font-semibold text-ink-subtle">{formatMoney(s?.todayEarnings ?? 0)}</span>}
            </p>
          </div>
          <p className="text-right text-[13px] text-ink-muted">This week<br /><b className="text-[15px] text-ink">{fmt(s?.weekMinutes)} of 40h</b></p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-navy-50"><div className="h-full rounded-full bg-volt-500" style={{ width: `${weekPct}%` }} /></div>
        {timeMode === 'manual' && (
          <button
            onClick={() => setShowAddHours(true)}
            className="h-[54px] w-full rounded-2xl bg-volt-500 text-[17px] font-bold text-navy-900 transition-colors hover:bg-volt-400 active:bg-volt-600"
          >
            Add today's hours
          </button>
        )}
        {toSubmitValue !== '0m' && (
          <Link to="/me/timesheets" className="flex justify-between border-t border-navy-50 pt-3 text-sm">
            <span className="text-ink-muted">Timesheet to submit</span>
            <span className="font-semibold text-ink">{toSubmitValue} ›</span>
          </Link>
        )}
      </section>

      {/* Where you work */}
      {site && (
        <section className="space-y-3 rounded-[22px] bg-white p-[18px]">
          {!scheduledSite && !todaySchedule.isLoading && (
            <p className="rounded-xl bg-navy-50 px-3 py-2 text-sm font-semibold text-ink">No shift scheduled for you today.</p>
          )}
          <p className="text-[13px] font-semibold text-ink-muted">{siteLabel}</p>
          <div>
            <p className="text-[19px] font-bold text-ink">{site.name}</p>
            {site.address && <p className="mt-0.5 text-sm text-ink-muted">{site.address}</p>}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Link to={`/me/job-sites/${site.id}/plans`} className="grid h-[46px] place-items-center rounded-2xl bg-[#eef2fb] text-[15px] font-semibold text-navy-900">Plans</Link>
            {site.address
              ? <a href={`https://maps.google.com/?q=${encodeURIComponent(site.address)}`} target="_blank" rel="noreferrer" className="grid h-[46px] place-items-center rounded-2xl bg-[#eef2fb] text-[15px] font-semibold text-navy-900">Directions</a>
              : <Link to={`/me/job-sites/${site.id}/punch`} className="grid h-[46px] place-items-center rounded-2xl bg-[#eef2fb] text-[15px] font-semibold text-navy-900">Punch list</Link>}
          </div>
          {nextInspection && (
            <div className="flex justify-between border-t border-navy-50 pt-3 text-sm">
              <span className="text-ink-muted">Next inspection: {nextInspection.type}</span>
              <span className="font-semibold text-amber-700">{new Date(`${nextInspection.inspection_date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
            </div>
          )}
        </section>
      )}

      {/* Tools */}
      <div className="grid grid-cols-2 gap-2.5">
        <Tile to="/me/ask" title="Ask Volt" sub="Ask anything" />
        <Tile to="/me/materials" title="Materials" sub="Scan a receipt" />
        {benderEnabled && <Tile to="/me/bender" title="Pipe bender" sub="Offsets, saddles" />}
        <Tile to="/me/vehicle" title="My van" sub={myVan ? (vanFlag?.text ?? 'All good') : 'No van'} warn={!!vanFlag} />
      </div>

      {/* Recent shifts — last 3, tap to edit */}
      <Card className="rounded-[22px] border-0 shadow-none">
        <CardHeader className="flex items-center justify-between">
          <CardTitle>Recent hours</CardTitle>
          <Link to="/me/time-entries" className="text-sm font-medium text-navy-700 hover:text-ink">
            View all
          </Link>
        </CardHeader>
        <CardBody className="p-0">
          {recent.isLoading ? (
            <div className="p-4"><SkeletonRows rows={3} /></div>
          ) : recentEntries.length > 0 ? (
            <ul className="divide-y divide-navy-50">
              {recentEntries.map((e) => {
                const worked = e.clock_out ? minutesBetween(e.clock_in, e.clock_out) : null;
                return (
                  <li key={e.id}>
                    <button
                      onClick={() => e.clock_out && setEditing(e)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors active:bg-navy-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {e.job_site?.name ?? 'Job site'}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatDate(e.clock_in, timezone)} · {formatTime(e.clock_in, timezone)}
                          {e.clock_out ? ` – ${formatTime(e.clock_out, timezone)}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">
                        {worked == null ? (
                          <span className="text-volt-600">Active</span>
                        ) : (
                          formatDuration(worked)
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              icon={Clock}
              title="No shifts yet"
              description="Your shifts will show here."
            />
          )}
        </CardBody>
      </Card>

    </div>
      <CorrectionRequestModal open={showCorrection} onClose={() => setShowCorrection(false)} />
      <AddHoursModal open={showAddHours} onClose={() => setShowAddHours(false)} />
      <EditMyEntryModal entry={editing} onClose={() => setEditing(null)} />
    </>
  );
}
