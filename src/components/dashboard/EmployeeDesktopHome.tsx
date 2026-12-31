import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, ChevronRight, Clock, Coffee, LogIn, LogOut, MapPin, Package, Pencil, Ruler, Sparkles, type LucideIcon } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { formatDate, formatTime, minutesBetween } from '@/lib/datetime';
import { useActiveShift, useClockActions } from '@/hooks/useClock';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import type { TimeEntryDetail } from '@/hooks/types';
import type { JobSite } from '@/lib/database.types';
import { PhoneAlerts } from '@/components/PhoneAlerts';
import { JobSitesMap } from './JobSitesMap';

const pad = (n: number) => String(n).padStart(2, '0');
const hms = (sec: number) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
const hm = (min: number) => `${Math.floor(min / 60)}h ${pad(Math.round(min % 60))}m`;

function useNow(on: boolean) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => set((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [on]);
  return Date.now();
}

/** Dark "Today's shift" card: clock in/out (or Add hours in manual mode). */
function ShiftCard({ timezone, todayMinutes, defaultSiteId, mode, onAddHours, onCorrection, pendingRequests }: {
  timezone: string; todayMinutes: number; defaultSiteId: string | null; mode: 'clock' | 'manual';
  onAddHours: () => void; onCorrection: () => void; pendingRequests: number;
}) {
  const shift = useActiveShift();
  const sites = useMyAssignedSites();
  const { clockIn, startBreak, endBreak, clockOut } = useClockActions();
  const [siteId, setSiteId] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const active = shift.data ?? null;
  const openBreak = active?.breaks.find((b) => !b.ended_at) ?? null;
  const now = useNow(!!active);
  useEffect(() => { if (!siteId && defaultSiteId) setSiteId(defaultSiteId); }, [defaultSiteId, siteId]);

  let seconds = Math.round(todayMinutes * 60);
  if (active) {
    let s = Math.floor((now - Date.parse(active.clock_in)) / 1000);
    for (const b of active.breaks) s -= Math.floor(((b.ended_at ? Date.parse(b.ended_at) : now) - Date.parse(b.started_at)) / 1000);
    seconds = Math.max(0, s) + Math.round(todayMinutes * 60);
  }
  const status = active ? (openBreak ? 'On break' : 'On the clock') : 'Off shift';
  const dot = active ? (openBreak ? 'bg-amber-400' : 'bg-emerald-400') : 'bg-navy-300';
  const busy = clockIn.isPending || clockOut.isPending || startBreak.isPending || endBreak.isPending;
  const run = async (f: () => Promise<unknown>) => { setErr(null); try { await f(); } catch (e) { setErr(errorMessage(e)); } };

  return (
    <section className="relative flex flex-col overflow-hidden rounded-2xl bg-navy-900 p-5 text-white">
      <svg aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] text-white/[0.04]" viewBox="0 0 200 200" fill="none" stroke="currentColor">
        {[30, 45, 60, 75, 90, 105].map((r) => <circle key={r} cx="150" cy="50" r={r} strokeWidth="1" />)}
      </svg>
      <div className="relative flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Today's shift</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-navy-900">
          <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />{status}
        </span>
      </div>
      <p className="relative mt-4 text-[44px] font-bold leading-none sm:text-[52px] tracking-tight tabular-nums">{hms(seconds)}</p>
      <p className="relative mt-2 text-xs text-navy-300">
        {active ? `${active.job_site?.name ?? 'Job site'} · since ${formatTime(active.clock_in, timezone)}` : 'Recorded today'}
      </p>

      <div className="relative mt-auto pt-5">
        {mode === 'manual' ? (
          <button type="button" onClick={onAddHours} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-volt-500 text-sm font-semibold text-navy-900 hover:bg-volt-400">
            <Pencil className="h-4 w-4" /> Add today's hours
          </button>
        ) : active ? (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => run(() => (openBreak ? endBreak : startBreak).mutateAsync(active.id))}
              className="flex h-11 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/5 text-sm font-semibold hover:bg-white/10 disabled:opacity-60">
              <Coffee className="h-4 w-4" />{openBreak ? 'End break' : 'Start break'}
            </button>
            <button type="button" disabled={busy} onClick={() => run(() => clockOut.mutateAsync({ entryId: active.id, note: null }))}
              className="flex h-11 items-center justify-center gap-2 rounded-lg bg-volt-500 text-sm font-semibold text-navy-900 hover:bg-volt-400 disabled:opacity-60">
              <LogOut className="h-4 w-4" /> Clock out
            </button>
          </div>
        ) : (
          <>
            <label htmlFor="shift-site" className="mb-1.5 block text-xs font-semibold">Job site</label>
            <select id="shift-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}
              className="h-10 w-full rounded-lg border-0 bg-white px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-volt-400">
              <option value="">Select a job site…</option>
              {(sites.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button type="button" disabled={busy || !siteId} onClick={() => run(() => clockIn.mutateAsync({ jobSiteId: siteId, note: null }))}
              className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-volt-500 text-sm font-semibold text-navy-900 hover:bg-volt-400 disabled:opacity-60">
              <LogIn className="h-4 w-4" /> {clockIn.isPending ? 'Clocking in…' : 'Clock in'}
            </button>
          </>
        )}
        {err && <p role="alert" className="mt-2 text-xs text-red-300">{err}</p>}
        {mode === 'clock' && (
          <div className="mt-3 text-center">
            <button type="button" onClick={onCorrection} className="text-xs font-semibold underline underline-offset-2 hover:text-volt-400">Forgot to clock in or out?</button>
            {pendingRequests > 0 && <p className="mt-1 text-[11px] text-navy-300">Waiting for your manager: {pendingRequests} request(s)</p>}
          </div>
        )}
      </div>
    </section>
  );
}

function ToolTile({ to, icon: Icon, tint, label }: { to: string; icon: LucideIcon; tint: string; label: string }) {
  return (
    <Link to={to} className="flex h-14 items-center justify-start gap-2.5 rounded-2xl px-3.5 xl:justify-center xl:px-0 border border-navy-100 bg-white text-[13px] font-semibold text-ink shadow-card transition-shadow hover:shadow-card-hover">
      <span className={`grid h-8 w-8 place-items-center rounded-lg ${tint}`}><Icon className="h-4 w-4" /></span>{label}
    </Link>
  );
}

export function EmployeeDesktopHome(props: {
  firstName: string; timezone: string; todayMinutes: number; mode: 'clock' | 'manual';
  site: (Pick<JobSite, 'id' | 'name' | 'address'> & { lat?: number | null; lng?: number | null }) | null;
  siteLabel: string; benderEnabled: boolean; recent: TimeEntryDetail[];
  onAddHours: () => void; onCorrection: () => void; onEdit: (e: TimeEntryDetail) => void; pendingRequests: number;
}) {
  const { site, timezone } = props;
  const hasMap = site && site.lat != null && site.lng != null;
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: timezone });

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex items-start justify-between gap-3 sm:items-end">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[26px]">Hi, {props.firstName}</h1>
          <p className="text-xs text-ink-muted sm:text-sm">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: timezone })}</p>
        </div>
        <Link to="/me/schedule" className="shrink-0 whitespace-nowrap flex h-9 items-center gap-2 rounded-lg border border-navy-100 bg-white px-3 text-sm font-semibold text-ink hover:bg-navy-50">
          <CalendarClock className="h-4 w-4" /> My schedule
        </Link>
      </div>

      <PhoneAlerts text="Schedule, chat, inspections, and a reminder when you forget to clock out or submit hours. Even when the app is closed." />

      <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-2">
        <ShiftCard timezone={timezone} todayMinutes={props.todayMinutes} defaultSiteId={site?.id ?? null} mode={props.mode}
          onAddHours={props.onAddHours} onCorrection={props.onCorrection} pendingRequests={props.pendingRequests} />

        <section className="flex flex-col overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
          <div className="px-4 py-3">
            <h2 className="text-[15px] font-semibold text-ink">Today's assignment</h2>
            <p className="text-xs text-ink-subtle">{props.siteLabel}</p>
          </div>
          <div className="relative z-0 h-[160px] flex-none border-y border-navy-100 bg-navy-50 sm:h-[180px] xl:min-h-[180px] xl:flex-1">
            {hasMap ? (
              <JobSitesMap sites={[{ id: site.id, name: site.name, lat: Number(site.lat), lng: Number(site.lng), crewNow: 1, note: 'Your job site' }]} linkBase="/me/job-sites" zoom={13} />
            ) : (
              <div className="grid h-full place-items-center text-sm text-ink-muted"><MapPin className="h-6 w-6 text-ink-subtle" /></div>
            )}
          </div>
          {site ? (
            <Link to="/me/job-sites" className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-navy-50/50">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{site.name}</span>
                <span className="block truncate text-xs text-ink-muted">{site.address || 'No address yet'}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" />
            </Link>
          ) : (
            <p className="px-4 py-3 text-sm text-ink-muted">No job site assigned yet.</p>
          )}
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ToolTile to="/me/time-entries" icon={Clock} tint="bg-blue-50 text-blue-600" label="My hours" />
        <ToolTile to="/me/materials" icon={Package} tint="bg-amber-50 text-amber-600" label="Materials" />
        {props.benderEnabled ? <ToolTile to="/me/bender" icon={Ruler} tint="bg-emerald-50 text-emerald-600" label="Pipe Bender" />
          : <ToolTile to="/me/timesheets" icon={CalendarClock} tint="bg-emerald-50 text-emerald-600" label="Timesheets" />}
        <ToolTile to="/me/ask" icon={Sparkles} tint="bg-violet-50 text-violet-600" label="Ask Volt" />
      </div>

      <section className="overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink">Recent hours</h2>
          <Link to="/me/time-entries" className="text-sm font-medium text-navy-600 hover:text-ink">View all</Link>
        </div>
        {props.recent.length === 0 ? (
          <p className="border-t border-navy-50 px-4 py-8 text-center text-sm text-ink-muted">Your shifts will show here.</p>
        ) : (
          <ul>
            {props.recent.slice(0, 5).map((e) => {
              const isToday = new Date(e.clock_in).toLocaleDateString('en-CA', { timeZone: timezone }) === todayKey;
              let min = e.clock_out ? minutesBetween(e.clock_in, e.clock_out) : null;
              if (min != null) for (const b of e.breaks) if (b.ended_at) min -= minutesBetween(b.started_at, b.ended_at);
              return (
                <li key={e.id} className="mx-4 flex items-center justify-between gap-3 border-t border-navy-50 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{e.job_site?.name ?? 'Job site'}</span>
                    <span className="block text-xs text-ink-muted">
                      {isToday ? 'Today' : formatDate(e.clock_in, timezone)} · {formatTime(e.clock_in, timezone)}{e.clock_out ? ` – ${formatTime(e.clock_out, timezone)}` : ' · on the clock'}
                    </span>
                  </span>
                  {min == null ? (
                    <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">Active</span>
                  ) : (
                    <button type="button" onClick={() => props.onEdit(e)} title="Edit this shift"
                      className="flex items-center gap-1.5 rounded-lg border border-navy-100 px-3 py-1.5 text-sm font-semibold tabular-nums text-ink hover:bg-navy-50">
                      {hm(Math.max(0, min))}<ChevronRight className="h-3.5 w-3.5 text-ink-subtle" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
