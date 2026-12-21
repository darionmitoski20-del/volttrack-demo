import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { addDaysToKey, localDateKey, minutesBetween, weekRange } from '@/lib/datetime';
import { useCompanyContext } from './useCompanyContext';

export interface SiteWeek { minutes: number; material: number; punchOpen: number; crewNow: number }
export interface OwnerDashboardData {
  weekStart: string;
  dayMinutes: number[]; // Mon..Sun of this week
  weekMinutes: number;
  lastWeekMinutes: number;
  laborWeek: number;
  materialWeek: number;
  receiptsWeek: number;
  punchOpen: number;
  punchFixedWeek: number;
  sites: Record<string, SiteWeek>;
  lastOut: { name: string; at: string } | null;
  dayLabor: number[]; // Mon..Sun labor cost
  lastWeekLabor: number;
  daySites: number[]; // how many job sites had hours each day
  /** Today's finished time per employee: minutes, last job site and last clock-in. */
  today: Record<string, { minutes: number; siteId: string | null; lastIn: string }>;
}

interface EntryRow {
  employee_id: string; job_site_id: string | null; clock_in: string; clock_out: string | null;
  breaks: { started_at: string; ended_at: string | null }[];
  profile: { full_name: string | null } | null;
}

/** Everything the owner dashboard shows for this week, in one round of queries. */
export function useOwnerDashboard(rates: Map<string, number> | undefined) {
  const { companyId, timezone } = useCompanyContext();
  return useQuery({
    queryKey: ['owner-dashboard', companyId, timezone, rates ? rates.size : -1],
    queryFn: async (): Promise<OwnerDashboardData> => {
      const today = localDateKey(new Date(), timezone);
      const { weekStart } = weekRange(today);
      const lastWeekStart = addDaysToKey(weekStart, -7);
      const since = new Date(Date.now() - 16 * 24 * 3600 * 1000).toISOString();

      const [entries, materials, punch] = await Promise.all([
        supabase.from('time_entries')
          .select('employee_id, job_site_id, clock_in, clock_out, breaks(started_at, ended_at), profile:profiles!time_entries_employee_id_fkey(full_name)')
          .eq('company_id', companyId).gte('clock_in', since).returns<EntryRow[]>(),
        supabase.from('materials').select('job_site_id, price, quantity, receipt_url, description, created_at')
          .eq('company_id', companyId).gte('created_at', since),
        supabase.from('plan_issues').select('job_site_id, status, fixed_at')
          .eq('company_id', companyId).not('punch_list_id', 'is', null),
      ]);
      if (entries.error) throw entries.error;
      if (materials.error) throw materials.error;
      if (punch.error) throw punch.error;

      const sites: Record<string, SiteWeek> = {};
      const site = (id: string | null) => (sites[id ?? '-'] ??= { minutes: 0, material: 0, punchOpen: 0, crewNow: 0 });
      const dayMinutes = [0, 0, 0, 0, 0, 0, 0];
      let weekMinutes = 0, lastWeekMinutes = 0, laborWeek = 0;
      let lastOut: OwnerDashboardData['lastOut'] = null;
      const dayLabor = [0, 0, 0, 0, 0, 0, 0];
      const daySiteSets: Set<string>[] = Array.from({ length: 7 }, () => new Set<string>());
      let lastWeekLabor = 0;
      const todayMap: OwnerDashboardData['today'] = {};

      for (const e of entries.data) {
        if (!e.clock_out) { site(e.job_site_id).crewNow += 1; continue; }
        let min = minutesBetween(e.clock_in, e.clock_out);
        for (const b of e.breaks ?? []) if (b.ended_at) min -= minutesBetween(b.started_at, b.ended_at);
        min = Math.max(0, min);
        const day = localDateKey(e.clock_in, timezone);
        const ws = weekRange(day).weekStart;
        if (ws === weekStart) {
          weekMinutes += min;
          const idx = Math.round((Date.parse(day) - Date.parse(weekStart)) / 86400000);
          const cost = (min / 60) * (rates?.get(e.employee_id) ?? 0);
          if (idx >= 0 && idx < 7) {
            dayMinutes[idx] = (dayMinutes[idx] ?? 0) + min;
            dayLabor[idx] = (dayLabor[idx] ?? 0) + cost;
            if (e.job_site_id) daySiteSets[idx]!.add(e.job_site_id);
          }
          site(e.job_site_id).minutes += min;
          laborWeek += cost;
        } else if (ws === lastWeekStart) {
          lastWeekMinutes += min;
          lastWeekLabor += (min / 60) * (rates?.get(e.employee_id) ?? 0);
        }
        if (day === today) {
          const t = (todayMap[e.employee_id] ??= { minutes: 0, siteId: null, lastIn: e.clock_in });
          t.minutes += min;
          if (e.clock_in >= t.lastIn) { t.lastIn = e.clock_in; t.siteId = e.job_site_id; }
        }
        if (!lastOut || e.clock_out > lastOut.at) lastOut = { name: e.profile?.full_name ?? 'Someone', at: e.clock_out };
      }

      let materialWeek = 0;
      const receipts = new Set<string>();
      for (const m of materials.data ?? []) {
        if (weekRange(localDateKey(m.created_at, timezone)).weekStart !== weekStart) continue;
        const cost = (Number(m.price) || 0) * (Number(m.quantity) || 0);
        materialWeek += cost;
        site(m.job_site_id).material += cost;
        if (m.receipt_url || (m.description ?? '').startsWith('Receipt')) receipts.add(m.receipt_url ?? m.description ?? '');
      }

      let punchOpen = 0, punchFixedWeek = 0;
      for (const p of punch.data ?? []) {
        if (p.status === 'fixed') {
          if (p.fixed_at && weekRange(localDateKey(p.fixed_at, timezone)).weekStart === weekStart) punchFixedWeek += 1;
        } else {
          punchOpen += 1;
          site(p.job_site_id).punchOpen += 1;
        }
      }

      return { weekStart, dayMinutes, weekMinutes, lastWeekMinutes, laborWeek, materialWeek, receiptsWeek: receipts.size, punchOpen, punchFixedWeek, sites, lastOut, dayLabor, lastWeekLabor, daySites: daySiteSets.map((x) => x.size), today: todayMap };
    },
    refetchInterval: 60_000,
  });
}
