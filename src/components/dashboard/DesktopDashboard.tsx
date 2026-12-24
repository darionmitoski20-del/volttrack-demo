import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlarmClock, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, Clock, DollarSign, FileStack, List, ListChecks,
  Map as MapIcon, MapPin, MoreHorizontal, Package, Plus, Receipt, Timer, TrendingDown, TrendingUp, Truck, UserPlus, Users,
  CalendarClock, type LucideIcon,
} from 'lucide-react';
import { formatTime, minutesBetween } from '@/lib/datetime';
import type { OwnerDashboardData } from '@/hooks/useOwnerDashboard';
import type { ActiveWorker } from '@/hooks/useActiveWorkers';
import type { MemberWithProfile } from '@/hooks/types';
import type { JobSite } from '@/lib/database.types';
import { Avatar } from '@/components/ui/widgets';
import { JobSitesMap, type MapSite } from './JobSitesMap';

export interface DashTodo { key: string; tone: 'red' | 'amber' | 'blue'; title: string; sub: string; to: string }

const hm = (min: number) => {
  const m = Math.max(0, Math.round(min));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctChange = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const v = values.length >= 2 ? values : [0, ...values, ...(values.length ? [] : [0])];
  const w = 84, h = 30;
  const max = Math.max(...v, 1), min = Math.min(...v, 0);
  const pts = v.map((y, i) => [(i / (v.length - 1)) * w, h - 3 - ((y - min) / (max - min || 1)) * (h - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const id = `g${color.replace('#', '')}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden className="h-[26px] w-11 shrink sm:h-[30px] sm:w-[84px] sm:shrink-0">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Kpi({ icon: Icon, tint, label, value, unit, spark, color, foot, to }: {
  icon: LucideIcon; tint: string; label: string; value: string; unit?: string; spark: number[]; color: string; foot: React.ReactNode; to: string;
}) {
  return (
    <Link to={to} className="group min-w-0 rounded-2xl border border-navy-100 bg-white p-3.5 shadow-card sm:p-4 transition-shadow hover:shadow-card-hover">
      <div className="flex items-center gap-2">
        <span className={`grid h-7 w-7 place-items-center rounded-lg ${tint}`}><Icon className="h-4 w-4" /></span>
        <span className="truncate text-xs font-medium text-ink-muted sm:text-[13px]">{label}</span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-1.5">
        <p className="min-w-0 whitespace-nowrap text-lg font-bold leading-none tracking-tight text-ink tabular-nums sm:text-[26px]">
          {value}
          {unit && <span className="ml-1 text-sm font-medium text-ink-subtle sm:text-lg">{unit}</span>}
        </p>
        <span className="hidden min-[350px]:block"><Sparkline values={spark} color={color} /></span>
      </div>
      <div className="mt-2.5 truncate text-[11px] text-ink-muted sm:text-xs">{foot}</div>
    </Link>
  );
}

function Trend({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-ink-subtle">no data last week</span>;
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-flex items-center gap-0.5 font-semibold ${up ? 'text-emerald-600' : 'text-red-600'}`}>
        <Icon className="h-3.5 w-3.5" />{Math.abs(pct).toFixed(1)}%
      </span>
      vs last week
    </span>
  );
}

const TODO_STYLE: Record<string, { icon: LucideIcon; tint: string }> = {
  mc: { icon: AlarmClock, tint: 'bg-red-50 text-red-600' },
  ts: { icon: ClipboardCheck, tint: 'bg-blue-50 text-blue-600' },
  ot: { icon: Timer, tint: 'bg-amber-50 text-amber-600' },
  p: { icon: ListChecks, tint: 'bg-red-50 text-red-600' },
  ls: { icon: Package, tint: 'bg-amber-50 text-amber-600' },
  bid: { icon: FileStack, tint: 'bg-blue-50 text-blue-600' },
  ti: { icon: CalendarClock, tint: 'bg-violet-50 text-violet-600' },
  v: { icon: Truck, tint: 'bg-amber-50 text-amber-600' },
};
const todoStyle = (key: string) => TODO_STYLE[key] ?? TODO_STYLE[Object.keys(TODO_STYLE).find((k) => key.startsWith(k)) ?? 'ts']!;

type CrewStatus = 'working' | 'on_break' | 'missing_clockout' | 'off';
const STATUS: Record<CrewStatus, { label: string; cls: string; dot: string }> = {
  working: { label: 'Working', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  on_break: { label: 'On break', cls: 'bg-amber-50 text-amber-700', dot: 'bg-amber-500' },
  missing_clockout: { label: 'Missed clock-out', cls: 'bg-red-50 text-red-700', dot: 'bg-red-500' },
  off: { label: 'Off shift', cls: 'bg-navy-50 text-ink-muted', dot: 'bg-navy-300' },
};

export function DesktopDashboard(props: {
  timezone: string;
  data: OwnerDashboardData | undefined;
  loading: boolean;
  active: ActiveWorker[];
  crew: MemberWithProfile[];
  jobSites: JobSite[];
  todos: DashTodo[];
  hasRates: boolean;
  bidsEnabled: boolean;
  todayIdx: number;
  onScan: () => void;
  onboarding: React.ReactNode;
}) {
  const { timezone, data: d, active, crew, jobSites, todos, todayIdx } = props;
  const [view, setView] = useState<'map' | 'list'>('map');
  const [addOpen, setAddOpen] = useState(false);
  const [allTodos, setAllTodos] = useState(false);
  const now = new Date();

  const siteName = (id: string | null | undefined) => jobSites.find((s) => s.id === id)?.name ?? '—';
  const upTo = <T,>(a: T[]) => a.slice(0, Math.max(2, todayIdx + 1));
  const cum = (a: number[]) => a.reduce<number[]>((acc, x) => [...acc, (acc[acc.length - 1] ?? 0) + x], []);

  const working = active.filter((w) => w.status === 'working').length;
  const onBreak = active.filter((w) => w.status === 'on_break').length;
  const missing = active.filter((w) => w.status === 'missing_clockout').length;
  // Someone with a shift left open for 12h+ is still clocked in (the card
  // in "Needs attention" asks the owner to fix it), so count them here too.
  const onClock = working + onBreak + missing;
  const crewTotal = crew.filter((m) => m.role !== 'owner' && m.status === 'active').length;
  const activeSites = jobSites.filter((s) => s.status === 'active');
  const planned = jobSites.filter((s) => s.status === 'planned').length;
  const staffed = activeSites.filter((s) => (d?.sites[s.id]?.crewNow ?? 0) > 0).length;

  const mapSites: MapSite[] = useMemo(
    () => jobSites
      .filter((s) => s.lat != null && s.lng != null && s.status !== 'completed' && s.status !== 'archived')
      .map((s) => ({ id: s.id, name: s.name, lat: Number(s.lat), lng: Number(s.lng), crewNow: d?.sites[s.id]?.crewNow ?? 0 })),
    [jobSites, d],
  );
  const listSites = jobSites.filter((s) => s.status === 'active' || s.status === 'planned' || (d?.sites[s.id]?.minutes ?? 0) > 0);
  const shownView = mapSites.length ? view : 'list';

  // Crew activity: everyone on the crew, people on the clock first.
  const rows = useMemo(() => {
    const byUser = new Map(active.map((w) => [w.entry.employee_id, w]));
    return crew
      .filter((m) => m.role !== 'owner' && m.status === 'active')
      .map((m) => {
        const w = byUser.get(m.user_id);
        const t = d?.today[m.user_id];
        let live = 0;
        if (w) {
          live = minutesBetween(w.entry.clock_in, now);
          for (const b of w.entry.breaks) live -= minutesBetween(b.started_at, b.ended_at ?? now.toISOString());
        }
        const status: CrewStatus = w ? w.status : 'off';
        return {
          id: m.user_id,
          name: m.profile?.full_name ?? 'Crew member',
          avatar: m.profile?.avatar_url ?? null,
          site: w ? w.entry.job_site?.name ?? '—' : t ? siteName(t.siteId) : '—',
          clockIn: w ? formatTime(w.entry.clock_in, timezone) : '—',
          minutes: Math.max(0, live) + (t?.minutes ?? 0),
          status,
          sort: w ? `0${w.entry.clock_in}` : t ? `1${t.lastIn}` : '2',
        };
      })
      .sort((a, b) => a.sort.localeCompare(b.sort));
  }, [crew, active, d, timezone]); // eslint-disable-line react-hooks/exhaustive-deps

  const hoursPct = d ? pctChange(d.weekMinutes, d.lastWeekMinutes) : null;
  const laborPct = d ? pctChange(d.laborWeek, d.lastWeekLabor) : null;
  const shownTodos = allTodos ? todos : todos.slice(0, 4);

  const quick = [
    { label: 'Scan receipt', icon: Receipt, onClick: props.onScan },
    ...(props.bidsEnabled ? [{ label: 'New bid', icon: FileStack, to: '/app/bids' }] : []),
    { label: 'Job site', icon: MapPin, to: '/app/job-sites' },
    { label: 'Invite crew member', icon: UserPlus, to: '/app/employees' },
    { label: 'Add hours', icon: Clock, to: '/app/timesheets?view=shifts' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 sm:items-end">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-[26px]">Dashboard</h1>
          <p className="text-xs text-ink-muted sm:text-sm">{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: timezone })}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden h-9 items-center gap-2 whitespace-nowrap rounded-lg border min-[350px]:flex border-navy-100 bg-white px-3 text-sm font-medium text-ink">
            <CalendarDays className="hidden h-4 w-4 text-ink-subtle sm:block" /> This week
          </span>
          <div className="relative">
            <button
              type="button"
              onClick={() => setAddOpen((v) => !v)}
              aria-expanded={addOpen}
              aria-label="Quick add" className="flex h-9 items-center gap-1.5 rounded-lg bg-volt-500 px-2.5 text-sm sm:px-3.5 font-semibold text-navy-900 hover:bg-volt-400"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} /><span className="hidden sm:inline">Quick add</span><ChevronDown className="hidden h-4 w-4 sm:block" />
            </button>
            {addOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setAddOpen(false)} aria-hidden />
                <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-navy-100 bg-white py-1 shadow-pop">
                  {quick.map((q) => {
                    const inner = (<><q.icon className="h-4 w-4 text-ink-muted" />{q.label}</>);
                    const cls = 'flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm text-ink hover:bg-navy-50';
                    return 'to' in q && q.to ? (
                      <Link key={q.label} to={q.to} className={cls} onClick={() => setAddOpen(false)}>{inner}</Link>
                    ) : (
                      <button key={q.label} type="button" className={cls} onClick={() => { setAddOpen(false); q.onClick?.(); }}>{inner}</button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={Users} tint="bg-emerald-50 text-emerald-600" label="On the clock" value={String(onClock)} unit={`/ ${crewTotal}`}
          spark={upTo(d?.dayMinutes ?? [])} color="#10b981" to="/app/live-hours"
          foot={<span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{missing > 0 ? `${working} working · ${missing} open 12h+` : `${working} working · ${onBreak} on break`}</span>} />
        <Kpi icon={Clock} tint="bg-blue-50 text-blue-600" label="Hours worked" value={props.loading ? '…' : hm(d?.weekMinutes ?? 0)}
          spark={upTo(cum(d?.dayMinutes ?? []))} color="#3b82f6" to="/app/timesheets?view=shifts" foot={(d?.weekMinutes ?? 0) > 0 ? <Trend pct={hoursPct} /> : <span>Week just started · last week {hm(d?.lastWeekMinutes ?? 0)}</span>} />
        <Kpi icon={DollarSign} tint="bg-violet-50 text-violet-600" label="Labor cost" value={props.loading ? '…' : usd(d?.laborWeek ?? 0)}
          spark={upTo(cum(d?.dayLabor ?? []))} color="#8b5cf6" to="/app/reports"
          foot={!props.hasRates ? <span>Set hourly rates to see labor</span> : (d?.laborWeek ?? 0) > 0 ? <Trend pct={laborPct} /> : <span>Last week {usd(d?.lastWeekLabor ?? 0)}</span>} />
        <Kpi icon={MapPin} tint="bg-amber-50 text-amber-600" label="Active job sites" value={String(activeSites.length)}
          spark={upTo(d?.daySites ?? [])} color="#f59e0b" to="/app/job-sites"
          foot={<span>{staffed} staffed · {planned} planned</span>} />
      </div>

      {props.onboarding}

      <div className="grid grid-cols-1 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
        <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-ink">Job sites</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> Live
              </span>
            </div>
            <div className="flex rounded-lg border border-navy-100 p-0.5 text-xs font-medium">
              {(['map', 'list'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={shownView === v} onClick={() => setView(v)} disabled={v === 'map' && !mapSites.length}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 capitalize ${shownView === v ? 'bg-navy-50 text-ink' : 'text-ink-muted hover:text-ink'} disabled:opacity-40`}>
                  {v === 'map' ? <MapIcon className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}{v}
                </button>
              ))}
            </div>
          </div>
          {shownView === 'map' ? (
            <div className="relative z-0 h-[240px] border-t border-navy-100 sm:h-[300px]">
              <JobSitesMap sites={mapSites} />
            </div>
          ) : (
            <div className="max-h-[300px] overflow-auto border-t border-navy-100">
              {listSites.length === 0 ? (
                <p className="py-10 text-center text-sm text-ink-muted">No active job sites yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white">
                    <tr className="text-left text-[11px] uppercase tracking-wide text-ink-subtle">
                      <th className="px-4 py-2 font-semibold">Job site</th>
                      <th className="px-2 py-2 font-semibold">On site</th>
                      <th className="px-2 py-2 text-right font-semibold">Hours</th>
                      <th className="px-4 py-2 text-right font-semibold">Punch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listSites.map((s) => {
                      const w = d?.sites[s.id];
                      return (
                        <tr key={s.id} className="border-t border-navy-50 hover:bg-navy-50/40">
                          <td className="px-4 py-2.5">
                            <Link to={`/app/job-sites/${s.id}`} className="font-medium text-ink hover:underline">{s.name}</Link>
                            <span className="block max-w-[260px] truncate text-xs text-ink-subtle">{s.client_name || s.address || s.status}</span>
                          </td>
                          <td className="px-2 py-2.5">
                            <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${(w?.crewNow ?? 0) > 0 ? 'bg-emerald-500' : 'bg-navy-200'}`} />{w?.crewNow ?? 0}</span>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{hm(w?.minutes ?? 0)}</td>
                          <td className={`px-4 py-2.5 text-right tabular-nums ${(w?.punchOpen ?? 0) > 0 ? 'font-semibold text-red-600' : ''}`}>{w?.punchOpen ?? 0}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-navy-100 bg-white shadow-card">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-ink">Needs attention</h2>
              {todos.length > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-navy-50 px-1.5 text-[11px] font-semibold text-ink-muted">{todos.length}</span>}
            </div>
            {todos.length > 4 && (
              <button type="button" onClick={() => setAllTodos((v) => !v)} className="rounded-md p-1 text-ink-subtle hover:bg-navy-50 hover:text-ink" aria-label={allTodos ? 'Show less' : 'Show all'}>
                <MoreHorizontal className="h-4 w-4" />
              </button>
            )}
          </div>
          {todos.length === 0 ? (
            <p className="border-t border-navy-50 px-4 py-10 text-center text-sm text-ink-muted">You're all caught up.</p>
          ) : (
            <ul className={allTodos ? 'max-h-[300px] overflow-y-auto' : ''}>
              {shownTodos.map((t) => {
                const st = todoStyle(t.key);
                return (
                  <li key={t.key}>
                    <Link to={t.to} className="flex items-center gap-3 border-t border-navy-50 px-4 py-3 hover:bg-navy-50/40">
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${st.tint}`}><st.icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{t.title}</span>
                        {t.sub && <span className="block truncate text-xs text-ink-muted">{t.sub}</span>}
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {todos.length > 4 && (
            <button type="button" onClick={() => setAllTodos((v) => !v)} className="block w-full border-t border-navy-50 py-2.5 text-center text-xs font-semibold text-navy-600 hover:text-ink">
              {allTodos ? 'Show less' : `See all ${todos.length}`}
            </button>
          )}
        </section>
      </div>

      <section className="overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink">Crew activity</h2>
          <Link to="/app/live-hours" className="text-sm font-medium text-navy-600 hover:text-ink">View all</Link>
        </div>
        {rows.length === 0 ? (
          <p className="border-t border-navy-50 px-4 py-8 text-center text-sm text-ink-muted">No crew yet. Invite someone from Crew.</p>
        ) : (
          <>
          <ul className="sm:hidden">
            {rows.slice(0, 8).map((r) => {
              const st = STATUS[r.status];
              return (
                <li key={r.id} className="border-t border-navy-50">
                  <Link to={`/app/employees/${r.id}`} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={r.name} url={r.avatar} id={r.id} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{r.name}</span>
                      <span className="block truncate text-xs text-ink-muted">{r.site}{r.clockIn !== '—' ? ` · in ${r.clockIn}` : ''}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${st.cls}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />{st.label}
                      </span>
                      <span className="mt-1 block text-sm font-semibold tabular-nums text-ink">{r.minutes > 0 ? hm(r.minutes) : '—'}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-y border-navy-50 bg-navy-50/40 text-left text-xs text-ink-muted">
                  <th className="px-4 py-2 font-medium">Employee</th>
                  <th className="px-2 py-2 font-medium">Job site</th>
                  <th className="px-2 py-2 font-medium">Clock in</th>
                  <th className="px-2 py-2 font-medium">Today</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 8).map((r) => {
                  const st = STATUS[r.status];
                  return (
                    <tr key={r.id} className="border-t border-navy-50 hover:bg-navy-50/30">
                      <td className="px-4 py-2.5">
                        <Link to={`/app/employees/${r.id}`} className="flex items-center gap-2.5 font-medium text-ink hover:underline">
                          <Avatar name={r.name} url={r.avatar} id={r.id} size="sm" />{r.name}
                        </Link>
                      </td>
                      <td className="px-2 py-2.5 text-ink-muted">
                        <span className="inline-flex items-center gap-1.5">{r.site !== '—' && <MapPin className="h-3.5 w-3.5 text-ink-subtle" />}{r.site}</span>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-ink">{r.clockIn}</td>
                      <td className="px-2 py-2.5 font-medium tabular-nums text-ink">{r.minutes > 0 ? hm(r.minutes) : '—'}</td>
                      <td className="px-2 py-2.5">
                        <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium ${st.cls}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${st.dot}`} />{st.label}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        <Link to={`/app/employees/${r.id}`} aria-label={`Open ${r.name}`} className="inline-grid h-7 w-7 place-items-center rounded-md text-ink-subtle hover:bg-navy-50 hover:text-ink">
                          <MoreHorizontal className="h-4 w-4" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
    </div>
  );
}
