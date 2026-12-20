import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';

export interface TimeCorrection {
  id: string;
  employee_id: string;
  kind: 'in' | 'out';
  job_site_id: string;
  requested_in: string | null;
  requested_out: string;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected';
  owner_note: string | null;
  created_at: string;
  employee: { full_name: string } | null;
  job_site: { name: string } | null;
}

/** Correction requests: the owner sees the whole company's, an employee sees their own. */
export function useCorrections(onlyPending = false) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['time-corrections', companyId, onlyPending],
    queryFn: async (): Promise<TimeCorrection[]> => {
      let q = supabase
        .from('time_corrections')
        .select('id, employee_id, kind, job_site_id, requested_in, requested_out, note, status, owner_note, created_at, employee:profiles!time_corrections_employee_id_fkey(full_name), job_site:job_sites(name)')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (onlyPending) q = q.eq('status', 'pending');
      const { data, error } = await q.returns<TimeCorrection[]>();
      if (error) throw error;
      return data ?? [];
    },
  });
}

function useRefresh() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['time-corrections', companyId] });
    void qc.invalidateQueries({ queryKey: ['time-entries', companyId] });
    void qc.invalidateQueries({ queryKey: ['active-shift', userId] });
    void qc.invalidateQueries({ queryKey: ['my-hours', userId] });
    void qc.invalidateQueries({ queryKey: ['active-workers', companyId] });
  };
}

export function useRequestCorrection() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (i: { kind: 'in' | 'out'; jobSiteId: string | null; inIso: string | null; outIso: string; note: string }) => {
      const { error } = await supabase.rpc('request_time_correction', {
        p_kind: i.kind, p_job_site_id: i.jobSiteId, p_in: i.inIso, p_out: i.outIso, p_note: i.note || null,
      } as never);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}

export function useDecideCorrection() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (i: { id: string; approve: boolean; note?: string }) => {
      const { error } = await supabase.rpc('decide_time_correction', { p_id: i.id, p_approve: i.approve, p_owner_note: i.note ?? null } as never);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
}
