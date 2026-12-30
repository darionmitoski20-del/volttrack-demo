import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';

/** What the owner can let a manager do. The database checks every one of them again. */
export type Perm = 'live' | 'hours' | 'schedule';
export const PERMS: { key: Perm; label: string; about: string; short: string }[] = [
  { key: 'live', label: 'See who is working now', about: 'Where their people are clocked in, and the hours this week.', short: 'Sees who is working' },
  { key: 'hours', label: 'Approve and correct hours', about: 'Timesheets and "I forgot to clock in" requests from their people.', short: 'Approves hours' },
  { key: 'schedule', label: 'Plan the schedule', about: 'Sends their people to their job sites. Each one gets a phone alert.', short: 'Plans the schedule' },
];
/** "Sees who is working, approves hours" */
export const canText = (perms: Perm[]) => {
  const t = PERMS.filter((p) => perms.includes(p.key)).map((p, i) => (i ? p.short.toLowerCase() : p.short)).join(', ');
  return t || 'Everything is switched off';
};
export const PRESETS: { name: string; perms: Perm[] }[] = [
  { name: 'Basic', perms: ['live'] },
  { name: 'Standard', perms: ['live', 'hours', 'schedule'] },
];
export const presetOf = (perms: Perm[]) => PRESETS.find((p) => p.perms.length === perms.length && p.perms.every((x) => perms.includes(x)))?.name ?? null;

type Rpc = (f: string, a: object) => Promise<{ data: unknown; error: { message: string } | null }>;
async function rpc<R = null>(name: string, args: object): Promise<R> {
  const { data, error } = await (supabase.rpc as unknown as Rpc)(name, args);
  if (error) throw new Error(error.message);
  return data as R;
}

// ---------------------------------------------------------------- the manager himself

export interface MyManager { perms: Perm[]; all_sites: boolean; sites: string[]; people: string[] }

/** The signed-in worker's rights as a manager, or null. Asked again every minute and when he comes back to the app, so a right the owner takes away leaves the menu too. */
export function useMyManager() {
  const { companyId, userId, role } = useCompanyContext();
  const q = useQuery({
    enabled: role === 'employee',
    queryKey: ['my-manager', companyId, userId],
    staleTime: 10_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: () => rpc<MyManager | null>('my_manager', { p_company: companyId }),
  });
  return { me: role === 'employee' ? q.data ?? null : null, loading: role === 'employee' && q.isLoading };
}

/** Whose hours and which job sites a page may show: everything for the owner, his own crew for a manager. */
export function useScope() {
  const { role, userId } = useCompanyContext();
  const { me } = useMyManager();
  const isOwner = role === 'owner';
  return {
    isOwner,
    userId,
    /** One of my people. Never myself: my own hours go to the owner. */
    mine: (id: string) => isOwner || !!me?.people.includes(id),
    site: (id: string) => isOwner || !!me && (me.all_sites || me.sites.includes(id)),
  };
}

// ---------------------------------------------------------------- the owner

export interface Manager { user_id: string; perms: Perm[]; all_sites: boolean; sites: string[] }

export function useManagers() {
  const { companyId, role } = useCompanyContext();
  return useQuery({
    enabled: role === 'owner',
    queryKey: ['managers', companyId],
    queryFn: async (): Promise<Manager[]> => {
      const [m, s] = await Promise.all([
        supabase.from('managers').select('user_id, perms, all_sites').eq('company_id', companyId).order('created_at'),
        supabase.from('manager_sites').select('user_id, job_site_id').eq('company_id', companyId),
      ]);
      if (m.error) throw m.error;
      if (s.error) throw s.error;
      return (m.data as unknown as Omit<Manager, 'sites'>[]).map((x) => ({ ...x, sites: s.data.filter((y) => y.user_id === x.user_id).map((y) => y.job_site_id) }));
    },
  });
}

export function useManagerActions() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  const onSuccess = () => {
    void qc.invalidateQueries({ queryKey: ['managers', companyId] });
    void qc.invalidateQueries({ queryKey: ['employees', companyId] });
  };
  const save = useMutation({
    mutationFn: (i: { userId: string; perms: Perm[]; allSites: boolean; sites: string[]; people: string[] }) =>
      rpc('manager_save', { p_company: companyId, p_user: i.userId, p_perms: i.perms, p_all_sites: i.allSites, p_sites: i.sites, p_people: i.people }),
    onSuccess,
  });
  const remove = useMutation({ mutationFn: (userId: string) => rpc('manager_remove', { p_company: companyId, p_user: userId }), onSuccess });
  const setManager = useMutation({
    mutationFn: (i: { userId: string; managerId: string | null }) => rpc('member_set_manager', { p_company: companyId, p_user: i.userId, p_manager: i.managerId }),
    onSuccess,
  });
  return { save, remove, setManager };
}
