import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';
import type { ScheduleCrew, ScheduleSite } from '@/lib/database.types';

export type SiteDay = ScheduleSite & {
  site: { id: string; name: string; address: string | null } | null;
  crew: (ScheduleCrew & { person: { full_name: string } | null })[];
};

/** Day key in the company's time zone, n days from today. */
export function dayKey(tz: string, plus = 0) {
  const d = new Date(`${new Date().toLocaleDateString('en-CA', { timeZone: tz })}T12:00:00`);
  d.setDate(d.getDate() + plus);
  return d.toLocaleDateString('en-CA');
}
export const addDays = (key: string, n: number) => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
export const fmtTime = (t: string) => { const [h = 0, m = 0] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
export const fmtDay = (key: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(`${key}T12:00:00`).toLocaleDateString('en-US', opts);

export function useSchedule(from: string, to: string) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['schedule', companyId, from, to],
    queryFn: async (): Promise<SiteDay[]> => {
      const { data, error } = await supabase.from('schedule_sites')
        .select('*, site:job_sites(id, name, address), crew:schedule_crew(*, person:profiles(full_name))')
        .eq('company_id', companyId).gte('day', from).lte('day', to).order('start_time');
      if (error) throw error;
      return data as never;
    },
  });
}

/** How a person was told: phone alert, only in the app, made-up demo crew, or nothing to tell. */
export type Told = 'phone' | 'app' | 'demo' | 'none';

/** When this person was last told about the day; null = not yet. */
export const toldAt = (row: SiteDay, c: ScheduleCrew) => c.notified_at ?? row.sent_at;
/** Does he have the current time and note? */
export const upToDate = (row: SiteDay, c: ScheduleCrew) => { const t = toldAt(row, c); return !!t && !(row.changed_at && new Date(row.changed_at) > new Date(t)); };

async function rpc<R = null>(name: string, args: object): Promise<R> {
  const { data, error } = await (supabase.rpc as unknown as (f: string, a: object) => Promise<{ data: R; error: { message: string } | null }>)(name, args);
  if (error) throw new Error(error.message);
  return data;
}

const inv = (qc: ReturnType<typeof useQueryClient>) => void qc.invalidateQueries({ queryKey: ['schedule'] });

export function useScheduleActions() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  const useAct = <A, R>(fn: (a: A) => Promise<R>) => useMutation({ mutationFn: fn, onSuccess: () => inv(qc) });

  /** Put a job site on a day (or change its time / note). Returns the row id. */
  const saveSite = useAct(async ({ day, jobSiteId, start, note }: { day: string; jobSiteId: string; start?: string; note?: string | null }) => {
    const row: Record<string, unknown> = { company_id: companyId, day, job_site_id: jobSiteId };
    if (start) row.start_time = start;
    if (note !== undefined) row.note = note;
    const { data, error } = await supabase.from('schedule_sites').upsert(row as never, { onConflict: 'company_id,day,job_site_id' }).select('id').single();
    if (error) throw error;
    return (data as { id: string }).id;
  });
  const removeSite = useAct((id: string) => rpc('schedule_remove_site', { p_schedule: id }));
  /** Send a person to a job site that day (or nowhere when scheduleId is null). He is told right away. */
  const assign = useAct(({ day, userId, scheduleId }: { day: string; userId: string; scheduleId: string | null }) =>
    rpc<Told>('schedule_assign', { p_company: companyId, p_day: day, p_user: userId, p_schedule: scheduleId }));
  /** Owner: copy one day's job sites, times, notes and crew onto another day (replaces it). */
  const copyDay = useAct(async ({ from, to, onlyMine }: { from: string; to: string; onlyMine?: boolean }) => {
    if (onlyMine) { await rpc('schedule_copy_mine', { p_company: companyId, p_from: from, p_to: to }); return; }   // a manager: his people, his job sites
    const { data: src, error } = await supabase.from('schedule_sites').select('*, crew:schedule_crew(user_id)').eq('company_id', companyId).eq('day', from);
    if (error) throw error;
    if (!src?.length) throw new Error('Nothing to copy on that day.');
    await supabase.from('schedule_sites').delete().eq('company_id', companyId).eq('day', to);
    for (const s of src as (ScheduleSite & { crew: { user_id: string }[] })[]) {
      const { data: row, error: e2 } = await supabase.from('schedule_sites').insert({ company_id: companyId, day: to, job_site_id: s.job_site_id, start_time: s.start_time, note: s.note } as never).select('id').single();
      if (e2) throw e2;
      const id = (row as { id: string }).id;
      if (s.crew.length) {
        const { error: e3 } = await supabase.from('schedule_crew').insert(s.crew.map((c) => ({ schedule_id: id, company_id: companyId, day: to, user_id: c.user_id })) as never);
        if (e3) throw e3;
      }
    }
  });
  /** Tells only the people who do not have the latest version of the day. Returns how many. */
  const send = useAct((day: string) => rpc<number>('schedule_send', { p_company: companyId, p_day: day }));
  const seen = useAct((day: string) => rpc('schedule_seen', { p_company: companyId, p_day: day }));
  return { saveSite, removeSite, assign, copyDay, send, seen };
}
