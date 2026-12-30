import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useIsDemo } from '@/hooks/useDemo';
import { useEmployees } from '@/hooks/useEmployees';
import { useJobSites } from '@/hooks/useJobSites';
import { useScope } from '@/hooks/useManagers';
import { useVehicles } from '@/hooks/useVehicles';
import { addDays, dayKey, fmtDay, fmtTime, toldAt, upToDate, useSchedule, useScheduleActions, type SiteDay } from '@/hooks/useSchedule';
import { errorMessage } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const initials = (name?: string | null) => (name ?? '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** Schedule: owner plans who goes where; the employee sees his days. */
export function SchedulePage() {
  const { role } = useAuth();
  return role === 'owner' ? <Planner /> : <MySchedule />;
}
/** A manager plans his own people on his own job sites. */
export function CrewSchedulePage() { return <Planner />; }

// ============================================================================ owner and manager

function Planner() {
  const { isOwner, userId: me, mine, site: mySite } = useScope();
  const plans = (uid: string) => mine(uid) || uid === me;   // a manager also puts himself on a job site
  const { timezone } = useCompanyContext();
  const { profile } = useAuth();
  const demo = useIsDemo();
  const today = dayKey(timezone);
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => addDays(today, i)), [today]);
  const [day, setDay] = useState(() => addDays(today, 1));
  const sched = useSchedule(addDays(today, -7), days[days.length - 1]!);
  const employees = useEmployees();
  const sites = useJobSites();
  const act = useScheduleActions();
  const [sheet, setSheet] = useState<null | { kind: 'person'; userId: string } | { kind: 'addTo'; row: SiteDay } | { kind: 'site'; row: SiteDay } | { kind: 'newSite' }>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); }, [toast]);

  // demo: the visitor stands in for the manager, so the made-up manager of the same name is not shown next to him
  const twin = (c: SiteDay['crew'][number]) => demo && !isOwner && c.user_id !== me && c.person?.full_name === profile?.full_name;
  const allRows = (sched.data ?? []).filter((r) => r.day === day).map((r) => ({ ...r, crew: r.crew.filter((c) => !twin(c)) }));
  // a manager sees his job sites, and the others only when one of his people is there
  const rows = isOwner ? allRows : allRows.filter((r) => mySite(r.job_site_id) || r.crew.some((c) => plans(c.user_id)));
  const open = rows.filter((r) => mySite(r.job_site_id));
  const people = (employees.data ?? []).filter((m) => m.status === 'active' && m.profile && m.role !== 'owner' && plans(m.user_id));
  const busy = new Set(allRows.flatMap((r) => r.crew.map((c) => c.user_id)));
  const free = people.filter((p) => !busy.has(p.user_id));
  const crew = rows.flatMap((r) => r.crew.filter((c) => plans(c.user_id)).map((c) => ({ r, c })));
  const waiting = crew.filter(({ r, c }) => !upToDate(r, c)).length;   // not told yet, or told an older time / note
  const anyTold = crew.some(({ r, c }) => toldAt(r, c));
  const daysWithPlan = new Set((sched.data ?? []).filter((r) => isOwner || r.crew.some((c) => plans(c.user_id))).map((r) => r.day));
  const name = (uid: string) => uid === me ? 'You' : people.find((p) => p.user_id === uid)?.profile?.full_name ?? 'Someone';

  const fail = (e: unknown) => setError(errorMessage(e));
  const moveTo = async (userId: string, row: SiteDay | null) => {
    setSheet(null); setError(null);
    const who = name(userId).split(' ')[0];
    try {
      const told = await act.assign.mutateAsync({ day, userId, scheduleId: row?.id ?? null });
      if (userId === me) return;
      if (told === 'phone') setToast(`${who} got a phone alert`);
      if (told === 'app') setToast(`${who} will see it in the app. Phone alerts are off on ${who}'s phone.`);
      if (told === 'demo') setToast(`On a real crew, ${who} gets a phone alert now`);
    } catch (e) { fail(e); }
  };

  return (
    <div className="-mx-4 -mt-5 min-h-full bg-[#f6f7fb] px-4 pb-32 pt-5 lg:mx-0 lg:mt-0 lg:rounded-2xl lg:p-6">
      <p className="text-sm text-ink-muted">{isOwner ? 'Crew schedule' : 'Your people on your job sites'}</p>
      <h1 className="text-[26px] font-extrabold tracking-tight text-ink">{isOwner ? 'Schedule' : 'Plan schedule'}</h1>

      <div className="-mx-1 mt-3.5 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {days.map((d) => (
          <button key={d} type="button" onClick={() => setDay(d)} className={cn('w-[52px] shrink-0 rounded-2xl py-2 text-center', d === day ? 'bg-navy-900 text-white' : 'bg-white text-ink')}>
            <span className={cn('block text-[11px] font-semibold', d === day ? 'text-navy-300' : 'text-ink-muted')}>{d === today ? 'Today' : fmtDay(d, { weekday: 'short' })}</span>
            <b className="block text-[17px]">{Number(d.slice(8))}</b>
            <i className={cn('mx-auto mt-1 block h-[5px] w-[5px] rounded-full bg-volt-500', !daysWithPlan.has(d) && 'invisible')} />
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm font-semibold text-ink">{fmtDay(day, { weekday: 'long', month: 'long', day: 'numeric' })}</p>

      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {rows.map((r) => (
        <section key={r.id} className="mt-3 rounded-[22px] bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[17px] font-bold text-ink">{r.site?.name ?? 'Job site'}</p>
              {r.site?.address && <p className="mt-0.5 truncate text-[13px] text-ink-muted">{r.site.address}</p>}
            </div>
            {mySite(r.job_site_id)
              ? <button type="button" onClick={() => setSheet({ kind: 'site', row: r })} className="shrink-0 rounded-[10px] bg-[#eef2fb] px-2.5 py-1.5 text-sm font-bold text-ink">{fmtTime(r.start_time)}</button>
              : <span className="shrink-0 px-1 py-1.5 text-sm font-bold text-ink-muted">{fmtTime(r.start_time)}</span>}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {r.crew.map((c) => !plans(c.user_id) ? (
              <span key={c.id} className="flex items-center rounded-full px-2.5 py-1 text-[13px] font-medium text-ink-muted">{(c.person?.full_name ?? '').split(' ')[0]}</span>
            ) : (
              <button key={c.id} type="button" onClick={() => setSheet({ kind: 'person', userId: c.user_id })} className="flex items-center gap-1.5 rounded-full bg-[#f3f4f6] py-1 pl-1 pr-2.5 text-[13px] font-semibold text-ink">
                <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-navy-900 text-[11px] font-bold text-white">{initials(c.person?.full_name)}</span>
                {c.user_id === me ? 'You' : (c.person?.full_name ?? '').split(' ')[0]}
                {upToDate(r, c)
                  ? <span className={cn('text-[11px]', c.seen_at ? 'font-bold text-emerald-700' : 'font-semibold text-ink-muted')}>{c.seen_at ? 'seen' : 'sent'}</span>
                  : <span className="text-[11px] font-semibold text-amber-800">not sent</span>}
              </button>
            ))}
            {mySite(r.job_site_id) && <button type="button" onClick={() => setSheet({ kind: 'addTo', row: r })} className="rounded-full border-[1.5px] border-dashed border-[#c9cfdb] px-3 py-1 text-[13px] font-semibold text-ink-muted">+ Add</button>}
          </div>
          {!mySite(r.job_site_id) && <p className="mt-2 text-[13px] text-ink-muted">Not one of your job sites. You can move your people to yours.</p>}
          {r.note && <p className="mt-2.5 rounded-xl bg-amber-50 px-2.5 py-2 text-[13px] text-amber-900">{r.note}</p>}
        </section>
      ))}

      {sched.isLoading ? <div className="mt-3 h-32 animate-pulse rounded-[22px] bg-white" /> : (
        <button type="button" onClick={() => setSheet({ kind: 'newSite' })} className="mt-3 h-12 w-full rounded-[14px] bg-white text-sm font-semibold text-navy-900">+ Add a job site to this day</button>
      )}

      <div className="mt-4">
        <h2 className="mb-2 text-[15px] font-bold text-ink-muted">Not scheduled ({free.length})</h2>
        <div className="flex flex-wrap gap-1.5">
          {free.map((p) => (
            <button key={p.user_id} type="button" onClick={() => setSheet({ kind: 'person', userId: p.user_id })} className="flex items-center gap-1.5 rounded-full bg-white py-1 pl-1 pr-3 text-[13px] font-semibold text-ink">
              <span className="grid h-[26px] w-[26px] place-items-center rounded-full bg-[#9ca3af] text-[11px] font-bold text-white">{initials(p.profile?.full_name)}</span>
              {p.user_id === me ? 'You' : p.profile?.full_name}
            </button>
          ))}
          {!free.length && <span className="text-sm text-ink-muted">{people.length ? 'Everyone has a job site.' : isOwner ? 'Invite your crew first.' : 'Nobody reports to you yet.'}</span>}
        </div>
      </div>

      {crew.length > 0 && waiting === 0 && <p className="mt-4 text-center text-[13px] text-ink-muted">Everyone on this day was notified.</p>}

      {/* bottom actions, only when there is something to do: on a phone a solid bar right on top of the menu (65px),
          so no card shows through or under it */}
      {!sched.isLoading && (crew.length === 0 || waiting > 0) && (
        <div className="fixed inset-x-0 bottom-[calc(65px+env(safe-area-inset-bottom))] z-20 flex gap-2 border-t border-[#eceef3] bg-white px-4 py-2.5 lg:static lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0">
          {!anyTold && (
            <button type="button" disabled={act.copyDay.isPending} onClick={() => act.copyDay.mutate({ from: addDays(day, -1), to: day, onlyMine: !isOwner }, { onSuccess: () => setToast(`Copied ${fmtDay(addDays(day, -1))}`), onError: fail })} className={cn('h-12 rounded-2xl bg-[#eef2fb] px-4 text-sm font-semibold text-navy-900 lg:bg-white', waiting ? 'shrink-0' : 'flex-1')}>Copy previous day</button>
          )}
          {waiting > 0 && (
            <button type="button" disabled={act.send.isPending} onClick={() => act.send.mutate(day, { onSuccess: (n) => setToast(n === 1 ? '1 person was notified' : `${n} people were notified`), onError: fail })} className="h-12 flex-1 rounded-2xl bg-volt-500 text-base font-bold text-navy-900 disabled:opacity-50">{anyTold ? `Send changes (${waiting})` : 'Send to crew'}</button>
          )}
        </div>
      )}

      {toast && <div className="fixed bottom-[calc(150px+env(safe-area-inset-bottom))] left-4 right-4 z-40 rounded-[14px] bg-navy-900 px-3.5 py-3 text-sm text-white lg:left-auto lg:right-8 lg:w-80">{toast}</div>}

      {sheet?.kind === 'person' && (
        <Sheet onClose={() => setSheet(null)} title={name(sheet.userId)} sub={sheet.userId === me ? 'Where do you go?' : `Where does ${name(sheet.userId).split(' ')[0]} go?`}>
          {open.map((r) => (
            <Opt key={r.id} on={r.crew.some((c) => c.user_id === sheet.userId)} onClick={() => void moveTo(sheet.userId, r)} title={r.site?.name ?? ''} sub={`${r.crew.length} people · ${fmtTime(r.start_time)}`} />
          ))}
          {!open.length && <p className="mt-2 text-sm text-ink-muted">Add a job site to this day first.</p>}
          <Opt on={false} onClick={() => void moveTo(sheet.userId, null)} title="Not working this day" />
        </Sheet>
      )}
      {sheet?.kind === 'addTo' && (
        <Sheet onClose={() => setSheet(null)} title={`Add to ${sheet.row.site?.name ?? ''}`}>
          {people.filter((p) => !sheet.row.crew.some((c) => c.user_id === p.user_id)).map((p) => {
            const at = allRows.find((r) => r.crew.some((c) => c.user_id === p.user_id));
            return <Opt key={p.user_id} on={false} onClick={() => void moveTo(p.user_id, sheet.row)} title={p.user_id === me ? 'You' : p.profile?.full_name ?? ''} sub={at ? `Now at ${at.site?.name}` : 'Free'} />;
          })}
        </Sheet>
      )}
      {sheet?.kind === 'site' && <SiteSheet row={sheet.row} onClose={() => setSheet(null)} onError={(e) => { setSheet(null); fail(e); }} />}
      {sheet?.kind === 'newSite' && (
        <Sheet onClose={() => setSheet(null)} title="Add a job site">
          {(sites.data ?? []).filter((s) => s.status !== 'completed' && s.status !== 'archived' && mySite(s.id) && !rows.some((r) => r.job_site_id === s.id)).map((s) => (
            <Opt key={s.id} on={false} title={s.name} sub={s.address ?? ''} onClick={() => { setSheet(null); act.saveSite.mutate({ day, jobSiteId: s.id }, { onError: fail }); }} />
          ))}
        </Sheet>
      )}
    </div>
  );
}

function SiteSheet({ row, onClose, onError }: { row: SiteDay; onClose: () => void; onError: (e: unknown) => void }) {
  const act = useScheduleActions();
  const [time, setTime] = useState(row.start_time.slice(0, 5));
  const [note, setNote] = useState(row.note ?? '');
  return (
    <Sheet onClose={onClose} title={row.site?.name ?? 'Job site'}>
      <label className="mt-3 block text-sm text-ink-muted">Start time</label>
      <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="mt-1.5 h-12 w-full rounded-[14px] border border-[#eceef3] bg-white px-3 text-[15px]" />
      <label className="mt-3 block text-sm text-ink-muted">Note for the crew</label>
      <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bring the bender, meet the inspector…" className="mt-1.5 w-full rounded-[14px] border border-[#eceef3] bg-white px-3 py-2.5 text-[15px]" />
      <button type="button" onClick={() => { act.saveSite.mutate({ day: row.day, jobSiteId: row.job_site_id, start: time || '07:00', note: note.trim() || null }, { onSuccess: onClose, onError }); }} className="mt-4 h-[54px] w-full rounded-2xl bg-volt-500 text-base font-bold text-navy-900">Save</button>
      <button type="button" onClick={() => { if (window.confirm('Remove this job site and its crew from this day? The crew will be notified.')) act.removeSite.mutate(row.id, { onSuccess: onClose, onError }); }} className="mt-2 h-11 w-full rounded-[14px] bg-white text-sm font-semibold text-red-700">Remove from this day</button>
    </Sheet>
  );
}

// ============================================================================ employee

function MySchedule() {
  const { timezone, userId } = useCompanyContext();
  const today = dayKey(timezone);
  const until = addDays(today, 13);
  const sched = useSchedule(today, until);
  const vehicles = useVehicles();
  const act = useScheduleActions();
  const mine = (d: string) => (sched.data ?? []).find((r) => r.day === d && r.crew.some((c) => c.user_id === userId && toldAt(r, c)));  // not before he is told
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const nextDay = Array.from({ length: 14 }, (_, i) => addDays(today, i)).find(mine) ?? null;
  const next = nextDay ? mine(nextDay)! : null;
  const meRow = next?.crew.find((c) => c.user_id === userId);
  const others = next?.crew.filter((c) => c.user_id !== userId).map((c) => (c.person?.full_name ?? '').split(' ')[0]) ?? [];
  const van = (vehicles.data ?? []).find((v) => v.driver_id === userId);
  const label = nextDay === today ? 'Today' : nextDay === addDays(today, 1) ? 'Tomorrow' : nextDay ? fmtDay(nextDay, { weekday: 'long' }) : '';

  return (
    <div className="-mx-4 -mt-5 min-h-full bg-[#f6f7fb] px-4 pb-10 pt-5 lg:mx-0 lg:mt-0 lg:rounded-2xl lg:p-6">
      <p className="text-sm text-ink-muted">Where you work</p>
      <h1 className="text-[26px] font-extrabold tracking-tight text-ink">My schedule</h1>

      {sched.isLoading ? <div className="mt-3.5 h-44 animate-pulse rounded-3xl bg-white" /> : next ? (
        <section className="mt-3.5 rounded-3xl bg-navy-900 p-[18px] text-white">
          <p className="text-[13px] font-semibold text-navy-300">{label} · {fmtDay(nextDay!)}</p>
          <p className="mt-1 text-[22px] font-extrabold leading-tight">{next.site?.name}</p>
          {next.site?.address && <p className="mt-0.5 text-sm text-[#d5dcea]">{next.site.address}</p>}
          <div className="mt-3 flex flex-wrap gap-2 text-[13px] font-semibold">
            <span className="rounded-[10px] bg-white/10 px-2.5 py-1.5">Start {fmtTime(next.start_time)}</span>
            {others.length > 0 && <span className="rounded-[10px] bg-white/10 px-2.5 py-1.5">With {others.join(', ')}</span>}
            {van && <span className="rounded-[10px] bg-white/10 px-2.5 py-1.5">{van.name}</span>}
          </div>
          {next.note && <p className="mt-3 rounded-xl bg-volt-500 px-3 py-2 text-sm font-semibold text-navy-900">{next.note}</p>}
          <div className="mt-3.5 flex gap-2">
            {meRow?.seen_at
              ? <div className="grid h-12 flex-1 place-items-center rounded-[14px] bg-white/10 font-bold">Got it ✓</div>
              : <button type="button" disabled={act.seen.isPending} onClick={() => act.seen.mutate(nextDay!)} className="h-12 flex-1 rounded-[14px] bg-volt-500 font-bold text-navy-900">Got it</button>}
            {next.site?.address && <a href={`https://maps.google.com/?q=${encodeURIComponent(next.site.address)}`} target="_blank" rel="noreferrer" className="grid h-12 place-items-center rounded-[14px] bg-white/10 px-4 text-sm font-semibold">Directions</a>}
          </div>
        </section>
      ) : (
        <p className="mt-3.5 rounded-[22px] bg-white p-4 text-sm text-ink-muted">No schedule yet.</p>
      )}

      <section className="mt-3 rounded-[22px] bg-white px-4 py-1">
        {days.map((d, i) => {
          const m = mine(d);
          return (
            <div key={d} className={cn('flex items-center justify-between gap-3 py-3 text-sm', i > 0 && 'border-t border-[#f0f2f6]')}>
              <b className="text-ink">{d === today ? 'Today' : fmtDay(d, { weekday: 'short', day: 'numeric' })}</b>
              <span className="min-w-0 text-right">
                {m ? <>{m.site?.name}<br /><span className="text-[13px] text-ink-muted">{fmtTime(m.start_time)}</span></> : <span className="text-[13px] text-ink-muted">Not scheduled yet</span>}
              </span>
            </div>
          );
        })}
      </section>
      <p className="mt-3 text-center text-xs text-ink-muted">You get a notification when somebody puts you on a job site or changes your day.</p>
    </div>
  );
}

// ============================================================================ bits

function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end sm:items-center sm:justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <div className="relative max-h-[88vh] w-full overflow-y-auto rounded-t-[28px] bg-[#f6f7fb] px-[18px] pt-3 sm:max-w-md sm:rounded-[28px]" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto mb-3 h-[5px] w-10 rounded-full bg-[#c9cfdb] sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="text-xl font-extrabold text-ink">{title}</h2>{sub && <p className="text-sm text-ink-muted">{sub}</p>}</div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-ink-muted"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Opt({ title, sub, on, onClick }: { title: string; sub?: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn('mt-2 block w-full rounded-2xl bg-white px-4 py-3.5 text-left', on && 'ring-2 ring-navy-900')}>
      <b className="block text-[15px] text-ink">{title}</b>
      {sub && <span className="block text-[13px] text-ink-muted">{sub}</span>}
    </button>
  );
}
