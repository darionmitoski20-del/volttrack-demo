import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Bid, BidStatus, JobSite } from '@/lib/database.types';
import { useCompanyContext } from './useCompanyContext';

/** A bid together with its job site (name, address, client). Route ids are the job site id. */
export type BidRow = Bid & { site: Pick<JobSite, 'id' | 'name' | 'address' | 'client_name' | 'status' | 'budget_amount' | 'start_date' | 'estimated_hours'> };

export const BID_STATUSES: { id: BidStatus; label: string; cls: string }[] = [
  { id: 'invited', label: 'Invited', cls: 'bg-indigo-100 text-indigo-800' },
  { id: 'estimating', label: 'Estimating', cls: 'bg-amber-100 text-amber-800' },
  { id: 'submitted', label: 'Submitted', cls: 'bg-blue-100 text-blue-800' },
  { id: 'won', label: 'Won', cls: 'bg-emerald-100 text-emerald-800' },
  { id: 'lost', label: 'Lost', cls: 'bg-slate-100 text-slate-600' },
];

export const bidStatus = (s: BidStatus) => BID_STATUSES.find((x) => x.id === s) ?? BID_STATUSES[0]!;

const SELECT = '*, site:job_sites(id, name, address, client_name, status, budget_amount, start_date, estimated_hours)';

export function useBids() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['bids', companyId],
    queryFn: async (): Promise<BidRow[]> => {
      const { data, error } = await supabase
        .from('bids')
        .select(SELECT)
        .eq('company_id', companyId)
        .order('due_at', { ascending: true, nullsFirst: false });
      if (error) throw error;
      return (data as unknown as BidRow[]).filter((b) => b.site);
    },
  });
}

/** One bid by its job site id. */
export function useBid(siteId: string) {
  return useQuery({
    queryKey: ['bid', siteId],
    queryFn: async (): Promise<BidRow | null> => {
      const { data, error } = await supabase.from('bids').select(SELECT).eq('job_site_id', siteId).maybeSingle();
      if (error) throw error;
      return data as unknown as BidRow | null;
    },
    enabled: Boolean(siteId),
  });
}

export interface BidInput {
  name: string;
  address: string | null;
  gc_name: string | null;
  gc_contact: string | null;
  scope: string | null;
  due_at: string | null;
  walkthrough_at: string | null;
  amount: number | null;
  notes: string | null;
  source?: 'manual' | 'email';
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['bids'] });
    void qc.invalidateQueries({ queryKey: ['bid'] });
    void qc.invalidateQueries({ queryKey: ['job-sites'] });
    void qc.invalidateQueries({ queryKey: ['job-site-options'] });
    void qc.invalidateQueries({ queryKey: ['job-site'] });
  };
}

/** New bid = a hidden job site (status 'bid') + its bid row. Returns the job site id. */
export function useCreateBid() {
  const { companyId, userId } = useCompanyContext();
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (input: BidInput): Promise<string> => {
      const site = await supabase
        .from('job_sites')
        .insert({
          company_id: companyId,
          name: input.name,
          address: input.address,
          client_name: input.gc_name,
          status: 'bid' as JobSite['status'],
          created_by: userId,
        } as never)
        .select('id')
        .single();
      if (site.error) throw site.error;
      const siteId = (site.data as { id: string }).id;
      const bid = await supabase.from('bids').insert({
        company_id: companyId,
        job_site_id: siteId,
        gc_name: input.gc_name,
        gc_contact: input.gc_contact,
        scope: input.scope,
        due_at: input.due_at,
        walkthrough_at: input.walkthrough_at,
        amount: input.amount,
        notes: input.notes,
        source: input.source ?? 'manual',
        status: 'invited',
        created_by: userId,
      } as never);
      if (bid.error) {
        await supabase.from('job_sites').delete().eq('id', siteId);
        throw bid.error;
      }
      return siteId;
    },
    onSuccess: done,
  });
}

export function useUpdateBid() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async ({ bid, input }: { bid: BidRow; input: BidInput }) => {
      const s = await supabase
        .from('job_sites')
        .update({ name: input.name, address: input.address, client_name: input.gc_name } as never)
        .eq('id', bid.job_site_id);
      if (s.error) throw s.error;
      const b = await supabase
        .from('bids')
        .update({
          gc_name: input.gc_name,
          gc_contact: input.gc_contact,
          scope: input.scope,
          due_at: input.due_at,
          walkthrough_at: input.walkthrough_at,
          amount: input.amount,
          notes: input.notes,
        } as never)
        .eq('id', bid.id);
      if (b.error) throw b.error;
    },
    onSuccess: done,
  });
}

/** Invited / Estimating / Submitted / Lost. Won goes through useWinBid. */
export function useSetBidStatus() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async ({ bid, status }: { bid: BidRow; status: BidStatus }) => {
      const patch: Partial<Bid> = { status };
      if (status === 'submitted') patch.submitted_at = new Date().toISOString();
      if (status === 'lost') patch.decided_at = new Date().toISOString();
      if (status !== 'lost' && status !== 'won') patch.decided_at = null;
      // A won bid that is set back: hide its job site again.
      if (bid.status === 'won' && status !== 'won') {
        const s = await supabase.from('job_sites').update({ status: 'bid' } as never).eq('id', bid.job_site_id);
        if (s.error) throw s.error;
      }
      const { error } = await supabase.from('bids').update(patch as never).eq('id', bid.id);
      if (error) throw error;
    },
    onSuccess: done,
  });
}

/** Won: the hidden job site becomes a real one (planned) with everything already on it. */
export function useWinBid() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async ({
      bid,
      start_date,
      estimated_hours,
    }: {
      bid: BidRow;
      start_date: string | null;
      estimated_hours: number | null;
    }) => {
      const s = await supabase
        .from('job_sites')
        .update({
          status: 'planned',
          start_date,
          estimated_hours,
          budget_amount: bid.amount,
        } as never)
        .eq('id', bid.job_site_id);
      if (s.error) throw s.error;
      const b = await supabase
        .from('bids')
        .update({ status: 'won', decided_at: new Date().toISOString() } as never)
        .eq('id', bid.id);
      if (b.error) throw b.error;
    },
    onSuccess: done,
  });
}

/** Deletes the bid and its hidden job site with its plans. */
export function useDeleteBid() {
  const done = useInvalidate();
  return useMutation({
    mutationFn: async (bid: BidRow) => {
      const { error } = await supabase.rpc('delete_job_site', { p_job_site_id: bid.job_site_id, p_delete_hours: false });
      if (error) throw error;
    },
    onSuccess: done,
  });
}

export interface ParsedInvite {
  name?: string | null;
  address?: string | null;
  gc_name?: string | null;
  gc_contact?: string | null;
  scope?: string | null;
  due_at?: string | null;
  walkthrough_at?: string | null;
}

/** AI reads a pasted bid invitation email and returns the fields it found. */
export function useParseInvite() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: async (text: string): Promise<ParsedInvite> => {
      const { data, error } = await supabase.functions.invoke('plan-ai', {
        body: { action: 'parse_invite', company_id: companyId, text, today: new Date().toISOString() },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return (data?.invite ?? {}) as ParsedInvite;
    },
  });
}
