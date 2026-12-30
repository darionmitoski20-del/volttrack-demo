import { Link } from 'react-router-dom';
import { CalendarRange, ChevronRight, MapPin, Phone, UserCheck } from 'lucide-react';
import { fmtDist, mapLink } from '@/lib/geo';
import { formatDuration, formatTime } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useCorrections } from '@/hooks/useCorrections';
import { useEmployees } from '@/hooks/useEmployees';
import { useLiveEmployeeHours, useLiveHoursRealtime } from '@/hooks/useLiveHours';
import { useMyManager } from '@/hooks/useManagers';
import { useTimesheets } from '@/hooks/useTimesheets';
import { Avatar, MemberStatusBadge, PageHeader } from '@/components/ui/widgets';
import { Card } from '@/components/ui/Card';
import { EmptyState, SkeletonRows } from '@/components/ui/states';

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** The manager's own page: what waits for him, and where his people are. */
export function MyCrewPage() {
  const { timezone } = useCompanyContext();
  const { me } = useMyManager();
  const can = (p: 'live' | 'hours' | 'schedule') => !!me?.perms.includes(p);
  const crew = useEmployees();
  const live = useLiveEmployeeHours();
  useLiveHoursRealtime();
  const sheets = useTimesheets(['submitted'], { enabled: can('hours') });
  const asks = useCorrections(true);

  const mine = (crew.data ?? []).filter((m) => me?.people.includes(m.user_id));
  const now = new Map((live.data ?? []).map((l) => [l.userId, l]));
  const working = mine.filter((m) => now.get(m.user_id)?.activeShift).length;
  const nSheets = (sheets.data ?? []).filter((t) => me?.people.includes(t.employee_id)).length;
  const nAsks = (asks.data ?? []).filter((t) => me?.people.includes(t.employee_id)).length;
  const wait = [nSheets && `${nSheets} ${nSheets === 1 ? 'timesheet' : 'timesheets'}`, nAsks && `${nAsks} ${nAsks === 1 ? 'request' : 'requests'}`].filter(Boolean).join(' and ');
  const sorted = [...mine].sort((a, b) => Number(!!now.get(b.user_id)?.activeShift) - Number(!!now.get(a.user_id)?.activeShift) || a.profile.full_name.localeCompare(b.profile.full_name));

  return (
    <div>
      <PageHeader title="My crew" subtitle={can('live') && mine.length ? `${working} of ${people(mine.length)} working now` : people(mine.length)} />

      {(can('hours') || can('schedule')) && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {can('hours') && <Go to="/me/crew/hours" icon={UserCheck} title="Approve hours" sub={wait ? `${wait} waiting for you` : 'Nothing is waiting'} strong={!!wait} />}
          {can('schedule') && <Go to="/me/crew/schedule" icon={CalendarRange} title="Plan schedule" sub="Who goes where" />}
        </div>
      )}

      <Card>
        {crew.isLoading ? <div className="p-4"><SkeletonRows rows={3} /></div> : !mine.length ? (
          <EmptyState title="Nobody reports to you yet" description="The owner picks your people in Crew." />
        ) : (
          <ul className="divide-y divide-navy-100">
            {sorted.map((m) => {
              const l = now.get(m.user_id);
              const s = can('live') ? l?.activeShift : null;
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <Avatar name={m.profile.full_name} url={m.profile.avatar_url} id={m.user_id} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{m.profile.full_name}</p>
                    {m.status !== 'active' ? <MemberStatusBadge status={m.status} /> : can('live') && (
                      <p className={s ? 'text-xs font-medium text-emerald-700' : 'text-xs text-ink-muted'}>{s ? `${s.jobSiteName}, since ${formatTime(s.clockIn, timezone)}` : 'Not clocked in'}</p>
                    )}
                    {s?.lat != null && s.lng != null && (
                      <a href={mapLink(s.lat, s.lng)} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-flex items-center gap-1 text-xs font-medium underline underline-offset-2 ${s.dist != null && s.dist > 300 ? 'text-amber-800' : 'text-ink-muted'}`}>
                        <MapPin className="h-3 w-3" aria-hidden />{s.dist == null ? 'Clock-in location' : s.dist > 300 ? `Clocked in ${fmtDist(s.dist)} from the site` : 'Clocked in on site'}
                      </a>
                    )}
                  </div>
                  {(can('live') || can('hours')) && (
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold tabular-nums text-ink">{formatDuration(l?.weekMinutes ?? 0)}</p>
                      <p className="text-xs text-ink-subtle">this week</p>
                    </div>
                  )}
                  {m.profile.phone && (
                    <a href={`tel:${m.profile.phone}`} aria-label={`Call ${m.profile.full_name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-navy-50 text-navy-900 hover:bg-navy-100"><Phone className="h-4 w-4" /></a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <p className="mt-3 px-1 text-xs text-ink-muted">Your own hours stay under My hours. The owner approves them.</p>
    </div>
  );
}

function Go({ to, icon: Icon, title, sub, strong }: { to: string; icon: typeof UserCheck; title: string; sub: string; strong?: boolean }) {
  return (
    <Link to={to} className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-navy-100 bg-white px-4 py-3 shadow-card hover:border-navy-300">
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${strong ? 'bg-volt-500 text-navy-900' : 'bg-navy-50 text-navy-900'}`}><Icon className="h-5 w-5" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <b className="block text-[15px] text-ink">{title}</b>
        <span className={`block text-[13px] ${strong ? 'font-semibold text-ink' : 'text-ink-muted'}`}>{sub}</span>
      </span>
      <ChevronRight className="h-5 w-5 text-ink-subtle" aria-hidden />
    </Link>
  );
}
