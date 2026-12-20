import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { PunchList } from '@/lib/database.types';
import { BUCKET } from '@/features/planreader/service';
import { useCompanyContext } from './useCompanyContext';

/** Punch lists of a job site, newest first. */
export function usePunchLists(jobSiteId: string) {
  return useQuery({
    queryKey: ['punch-lists', jobSiteId],
    queryFn: async (): Promise<PunchList[]> => {
      const { data, error } = await supabase
        .from('punch_lists')
        .select('*')
        .eq('job_site_id', jobSiteId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as PunchList[];
    },
    enabled: Boolean(jobSiteId),
  });
}

export interface PunchInput {
  title: string;
  from_name: string | null;
  received_on: string | null;
  due_on: string | null;
  notes: string | null;
  file: File | null;
}

/** Owner: add a punch list with the email / PDF it came in. */
export function useAddPunchList(jobSiteId: string) {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (d: PunchInput): Promise<string> => {
      let file_path: string | null = null;
      if (d.file) {
        const safe = d.file.name.replace(/[^\w.-]+/g, '_').slice(-80);
        file_path = `${companyId}/${jobSiteId}/punch/${crypto.randomUUID()}-${safe}`;
        const up = await supabase.storage.from(BUCKET).upload(file_path, d.file, {
          contentType: d.file.type || 'application/octet-stream',
        });
        if (up.error) throw up.error;
      }
      const { data, error } = await supabase.from('punch_lists').insert({
        company_id: companyId,
        job_site_id: jobSiteId,
        title: d.title,
        from_name: d.from_name,
        received_on: d.received_on,
        due_on: d.due_on,
        notes: d.notes,
        file_path,
        file_name: d.file?.name ?? null,
        file_type: d.file?.type || null,
        created_by: userId,
      } as never).select('id').single();
      if (error) {
        if (file_path) await supabase.storage.from(BUCKET).remove([file_path]);
        throw error;
      }
      return (data as { id: string }).id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['punch-lists'] }),
  });
}

/** Owner: delete a punch list, its items on the plan and its file. */
export function useDeletePunchList() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PunchList) => {
      const { error } = await supabase.from('punch_lists').delete().eq('id', p.id);
      if (error) throw error;
      if (p.file_path) await supabase.storage.from(BUCKET).remove([p.file_path]);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['punch-lists'] });
      void qc.invalidateQueries({ queryKey: ['plan-issues'] });
    },
  });
}

/** A link to open the uploaded email / PDF (valid 1 hour). */
export async function punchFileUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** AI reads the punch list (its file, or pasted email text) and returns the items. */
export function useParsePunch() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: async ({ punchId, text }: { punchId: string; text?: string }) => {
      const { data, error } = await supabase.functions.invoke('plan-ai', {
        body: { action: 'parse_punch', company_id: companyId, punch_list_id: punchId, text: text ?? '' },
      });
      if (error) {
        // the function's own message is in the response body
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? await ctx.json().then((j) => j?.error).catch(() => null) : null;
        throw new Error(msg || error.message);
      }
      if (data?.error) throw new Error(data.error);
      return (data?.items ?? []) as import('@/features/punch/place').AiPunchItem[];
    },
  });
}

/** Owner: save several punch items on the plan at once. */
export function useAddPunchItems(jobSiteId: string) {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ punchId, items }: { punchId: string; items: { sheet: string; x: number; y: number; note: string }[] }) => {
      if (!items.length) return;
      const { error } = await supabase.from('plan_issues').insert(
        items.map((i) => ({
          company_id: companyId, job_site_id: jobSiteId, punch_list_id: punchId, created_by: userId,
          sheet: i.sheet, x: i.x, y: i.y, note: i.note,
        })) as never,
      );
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['plan-issues'] }),
  });
}
