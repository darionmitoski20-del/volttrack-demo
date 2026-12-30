import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';

export interface SetupStep { id: string; label: string; description: string; done: boolean; to: string; cta: string }
interface Facts { site: string | null; plan: boolean; crew: boolean; hours: boolean; details: boolean }

const doneKey = (companyId: string) => `vt-setup-done:${companyId}`;
const isMarkedDone = (companyId: string) => { try { return localStorage.getItem(doneKey(companyId)) === '1'; } catch { return false; } };

/**
 * The first five things a new company does. Used by the card on the dashboard and the bar on every other page.
 * steps = null while loading, when everything is done, and for employees.
 */
export function useSetupSteps(): SetupStep[] | null {
  const { companyId, role } = useCompanyContext();
  const { pathname } = useLocation();
  const finished = isMarkedDone(companyId);
  const facts = useQuery({
    queryKey: ['setup-steps', companyId],
    enabled: role === 'owner' && !finished,
    staleTime: 30_000,
    queryFn: async (): Promise<Facts> => {
      const count = { count: 'exact' as const, head: true };
      const [site, plan, members, invites, hours, company] = await Promise.all([
        supabase.from('job_sites').select('id').eq('company_id', companyId).neq('status', 'bid').order('created_at').limit(1),
        supabase.from('plan_versions').select('id', count).eq('company_id', companyId),
        supabase.from('company_members').select('user_id', count).eq('company_id', companyId).eq('role', 'employee'),
        supabase.from('employee_invitations').select('id', count).eq('company_id', companyId),
        supabase.from('time_entries').select('id', count).eq('company_id', companyId),
        supabase.from('companies').select('address, phone').eq('id', companyId).maybeSingle(),
      ]);
      for (const r of [site, plan, members, invites, hours, company]) if (r.error) throw r.error;
      return {
        site: (site.data?.[0] as { id: string } | undefined)?.id ?? null,
        plan: (plan.count ?? 0) > 0,
        crew: (members.count ?? 0) + (invites.count ?? 0) > 0,
        hours: (hours.count ?? 0) > 0,
        details: !!(company.data?.address && company.data?.phone),
      };
    },
  });

  const f = facts.data;
  const allDone = !!f && !!f.site && f.plan && f.crew && f.hours && f.details;

  // Look again after something was saved, and when the owner opens another page.
  const saving = useIsMutating();
  const before = useRef({ saving, pathname });
  const { refetch } = facts;
  useEffect(() => {
    const was = before.current;
    before.current = { saving, pathname };
    if (role === 'owner' && f && !allDone && ((was.saving > 0 && saving === 0) || was.pathname !== pathname)) void refetch();
  }, [saving, pathname, role, f, allDone, refetch]);

  useEffect(() => {
    if (allDone) try { localStorage.setItem(doneKey(companyId), '1'); } catch { /* storage off: fine */ }
  }, [allDone, companyId]);

  if (role !== 'owner' || !f || allDone || finished) return null;   // the demo keeps the owner's answer after a switch
  return [
    { id: 'site', label: 'Create your first job site', description: 'Hours, plans and materials all belong to a job site.', done: !!f.site, to: '/app/job-sites', cta: 'Add job site' },
    { id: 'plan', label: 'Upload your first plan', description: 'AI reads the drawings and counts the devices for you.', done: f.plan, to: f.site ? `/app/job-sites/${f.site}/plans` : '/app/job-sites', cta: 'Upload plan' },
    { id: 'crew', label: 'Add a crew member', description: 'Send a link. They open it on their phone.', done: f.crew, to: '/app/employees', cta: 'Add crew' },
    { id: 'hours', label: 'Record the first hours', description: 'When your crew records hours, they show up here.', done: f.hours, to: '/app/timesheets?view=shifts', cta: 'View hours' },
    { id: 'details', label: 'Add your address and phone', description: 'They appear on your reports.', done: f.details, to: '/app/settings', cta: 'Add details' },
  ];
}
