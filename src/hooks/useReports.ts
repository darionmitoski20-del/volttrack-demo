import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { inclusiveRangeToUtc, localDateKey, weekRange, minutesBetween } from '@/lib/datetime';
import { useCompanyContext } from './useCompanyContext';

const WEEKLY_OT_THRESHOLD = 40 * 60; // minutes

export interface ReportFilters {
  startKey: string;
  endKey: string;
  employeeId?: string;
  jobSiteId?: string;
}

export interface EmployeeReportRow {
  id: string;
  name: string;
  regularMinutes: number;
  overtimeMinutes: number;
  breakMinutes: number;
  totalMinutes: number;
}

export interface JobSiteReportRow {
  id: string;
  name: string;
  actualMinutes: number;
  estimatedHours: number | null;
}

export interface DailyReportRow {
  dateKey: string;
  minutes: number;
}

export interface ReportData {
  byEmployee: EmployeeReportRow[];
  byJobSite: JobSiteReportRow[];
  daily: DailyReportRow[];
  totalMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  breakMinutes: number;
  missingClockOuts: number;
}

interface RawEntry {
  employee_id: string;
  job_site_id: string;
  clock_in: string;
  clock_out: string | null;
  status: string;
  job_site: { id: string; name: string } | null;
  profile: { id: string; full_name: string } | null;
  breaks: { started_at: string; ended_at: string | null }[];
}

export function useReports(filters: ReportFilters) {
  const { companyId, timezone } = useCompanyContext();
  return useQuery({
    queryKey: ['reports', companyId, filters, timezone],
    queryFn: async (): Promise<ReportData> => {
      // Overtime is a WEEKLY rule per employee across ALL job sites. So we load each
      // employee's entries for the whole Mon–Sun weeks that touch the range — without the
      // job-site filter — work out overtime chronologically (hours past 40 in the week are
      // OT), give each entry its share, and only then keep the entries the filters ask for.
      // That way "All job sites" and the sum of the single job-site reports always match.
      const fetchStartKey = weekRange(filters.startKey).weekStart;
      const fetchEndKey = weekRange(filters.endKey).weekEnd;
      const { startUtc, endUtcExclusive } = inclusiveRangeToUtc(fetchStartKey, fetchEndKey, timezone);

      let q = supabase
        .from('time_entries')
        .select(
          '*, job_site:job_sites(id, name), ' +
            'profile:profiles!time_entries_employee_id_fkey(id, full_name), ' +
            'breaks(started_at, ended_at)',
        )
        .eq('company_id', companyId)
        .gte('clock_in', startUtc)
        .lt('clock_in', endUtcExclusive);
      if (filters.employeeId) q = q.eq('employee_id', filters.employeeId);

      const [entriesRes, sitesRes] = await Promise.all([
        q.returns<RawEntry[]>(),
        supabase.from('job_sites').select('id, name, estimated_hours').eq('company_id', companyId).neq('status', 'bid'),
      ]);
      if (entriesRes.error) throw entriesRes.error;
      if (sitesRes.error) throw sitesRes.error;

      // 1) Worked minutes per finished entry, then split into regular / OT per employee-week.
      interface Split { e: RawEntry; dayKey: string; worked: number; brk: number; regular: number; overtime: number }
      const splits: Split[] = [];
      const sorted = [...entriesRes.data].sort((a, b) => (a.clock_in < b.clock_in ? -1 : 1));
      const weekUsed = new Map<string, number>(); // emp|weekStart -> minutes so far
      for (const e of sorted) {
        if (!e.clock_out) continue;
        let brk = 0;
        for (const b of e.breaks) if (b.ended_at) brk += minutesBetween(b.started_at, b.ended_at);
        const worked = Math.max(0, minutesBetween(e.clock_in, e.clock_out) - brk);
        const dayKey = localDateKey(e.clock_in, timezone);
        const key = `${e.employee_id}|${weekRange(dayKey).weekStart}`;
        const before = weekUsed.get(key) ?? 0;
        const regular = Math.max(0, Math.min(worked, WEEKLY_OT_THRESHOLD - before));
        weekUsed.set(key, before + worked);
        splits.push({ e, dayKey, worked, brk, regular, overtime: worked - regular });
      }

      // 2) Keep only what the filters ask for (date range + job site).
      const inRange = (dayKey: string) => dayKey >= filters.startKey && dayKey <= filters.endKey;
      const siteOk = (id: string) => !filters.jobSiteId || id === filters.jobSiteId;

      const empName = new Map<string, string>();
      const empAgg = new Map<string, { regular: number; overtime: number; brk: number }>();
      const siteMinutes = new Map<string, number>();
      const siteName = new Map<string, string>();
      const daily = new Map<string, number>();
      let breakTotal = 0;
      let missingClockOuts = 0;

      for (const e of entriesRes.data) {
        if (e.clock_out) continue;
        const dayKey = localDateKey(e.clock_in, timezone);
        if (!inRange(dayKey) || !siteOk(e.job_site_id)) continue;
        if (e.status === 'incomplete' || e.status === 'active') missingClockOuts += 1;
      }

      for (const s of splits) {
        const { e } = s;
        if (!inRange(s.dayKey) || !siteOk(e.job_site_id)) continue;
        if (e.profile) empName.set(e.employee_id, e.profile.full_name);
        if (e.job_site) siteName.set(e.job_site_id, e.job_site.name);
        breakTotal += s.brk;
        daily.set(s.dayKey, (daily.get(s.dayKey) ?? 0) + s.worked);
        siteMinutes.set(e.job_site_id, (siteMinutes.get(e.job_site_id) ?? 0) + s.worked);
        const agg = empAgg.get(e.employee_id) ?? { regular: 0, overtime: 0, brk: 0 };
        agg.regular += s.regular;
        agg.overtime += s.overtime;
        agg.brk += s.brk;
        empAgg.set(e.employee_id, agg);
      }

      let totalMinutes = 0;
      let regularTotal = 0;
      let overtimeTotal = 0;
      const byEmployee: EmployeeReportRow[] = [];
      for (const [empId, a] of empAgg) {
        const total = a.regular + a.overtime;
        totalMinutes += total;
        regularTotal += a.regular;
        overtimeTotal += a.overtime;
        byEmployee.push({
          id: empId,
          name: empName.get(empId) ?? 'Unknown',
          regularMinutes: a.regular,
          overtimeMinutes: a.overtime,
          breakMinutes: a.brk,
          totalMinutes: total,
        });
      }
      byEmployee.sort((a, b) => b.totalMinutes - a.totalMinutes);

      const estimatedBySite = new Map<string, number | null>();
      for (const s of sitesRes.data) estimatedBySite.set(s.id, s.estimated_hours);
      const byJobSite: JobSiteReportRow[] = [...siteMinutes.entries()]
        .map(([id, minutes]) => ({
          id,
          name: siteName.get(id) ?? 'Unknown',
          actualMinutes: minutes,
          estimatedHours: estimatedBySite.get(id) ?? null,
        }))
        .sort((a, b) => b.actualMinutes - a.actualMinutes);

      const dailyRows: DailyReportRow[] = [...daily.entries()]
        .map(([dateKey, minutes]) => ({ dateKey, minutes }))
        .sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));

      return {
        byEmployee,
        byJobSite,
        daily: dailyRows,
        totalMinutes,
        regularMinutes: regularTotal,
        overtimeMinutes: overtimeTotal,
        breakMinutes: breakTotal,
        missingClockOuts,
      };
    },
  });
}
