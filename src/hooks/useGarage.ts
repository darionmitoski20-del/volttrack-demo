import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';
import { toBase64 } from './useVehicles';
import type { GarageItem, GarageMove } from '@/lib/database.types';

const BUCKET = 'garage';
export const GARAGE_CATEGORIES = ['Wire', 'Pipe', 'Fittings', 'Boxes', 'Devices', 'Tools', 'Other'];
export const isLow = (i: GarageItem) => Number(i.min_qty) > 0 && Number(i.qty) < Number(i.min_qty);
export const fmtQty = (n: number) => (Number.isInteger(Number(n)) ? String(Number(n)) : Number(n).toFixed(1));

export function useGarageItems() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['garage-items', companyId],
    queryFn: async (): Promise<GarageItem[]> => {
      const { data, error } = await supabase.from('garage_items').select('*').eq('company_id', companyId).order('name');
      if (error) throw error;
      return data;
    },
  });
}

/** Signed links for the item photos (private bucket), fetched in one call. */
export function useGaragePhotoUrls(items: GarageItem[] | undefined) {
  const paths = [...new Set((items ?? []).map((i) => i.photo_path).filter(Boolean) as string[])].sort();
  return useQuery({
    queryKey: ['garage-photos', paths],
    enabled: paths.length > 0,
    staleTime: 50 * 60 * 1000,
    queryFn: async (): Promise<Record<string, string>> => {
      const out: Record<string, string> = {};
      for (const p of paths) if (p.startsWith('demo/')) out[p] = `${import.meta.env.BASE_URL}${p}`;
      const real = paths.filter((p) => !p.startsWith('demo/'));
      if (!real.length) return out;
      const { data } = await supabase.storage.from(BUCKET).createSignedUrls(real, 3600);
      for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
      return out;
    },
  });
}

export function useGarageMoves(itemId: string | null) {
  return useQuery({
    queryKey: ['garage-moves', itemId],
    enabled: !!itemId,
    queryFn: async (): Promise<(GarageMove & { who: { full_name: string } | null; site: { name: string } | null })[]> => {
      const { data, error } = await supabase.from('garage_moves')
        .select('*, who:profiles!garage_moves_user_id_fkey(full_name), site:job_sites(name)')
        .eq('item_id', itemId!).order('created_at', { ascending: false }).limit(10);
      if (error) throw error;
      return data as never;
    },
  });
}

export async function uploadGaragePhoto(companyId: string, file: File): Promise<string> {
  const path = `${companyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg' });
  if (error) throw new Error(`The photo could not be stored (${error.message})`);
  return path;
}

const invalidate = (qc: ReturnType<typeof useQueryClient>) => {
  void qc.invalidateQueries({ queryKey: ['garage-items'] });
  void qc.invalidateQueries({ queryKey: ['garage-moves'] });
};

export type GarageInput = Pick<GarageItem, 'name' | 'unit' | 'category' | 'qty' | 'min_qty' | 'location' | 'photo_path'>;

/** Owner: add several items at once (from a photo), or one by hand. */
export function useAddGarageItems() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: GarageInput[]): Promise<string[]> => {
      if (!rows.length) return [];
      const { data, error } = await supabase.from('garage_items')
        .insert(rows.map((r) => ({ ...r, company_id: companyId, created_by: userId })) as never).select('id, qty');
      if (error) throw error;
      const moves = ((data ?? []) as { id: string; qty: number }[]).filter((d) => Number(d.qty) > 0)
        .map((d) => ({ item_id: d.id, company_id: companyId, user_id: userId, change: d.qty, kind: 'add' }));
      if (moves.length) await supabase.from('garage_moves').insert(moves as never);
      return ((data ?? []) as { id: string }[]).map((d) => d.id);
    },
    onSuccess: () => invalidate(qc),
  });
}

export function useUpdateGarageItem() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ item, patch }: { item: GarageItem; patch: Partial<GarageInput> }) => {
      const { data, error } = await supabase.from('garage_items').update(patch as never).eq('id', item.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can change storage.');
      if (patch.qty != null && Number(patch.qty) !== Number(item.qty)) {
        await supabase.from('garage_moves').insert({ item_id: item.id, company_id: companyId, user_id: userId, change: Number(patch.qty) - Number(item.qty), kind: 'adjust' } as never);
      }
    },
    onSuccess: () => invalidate(qc),
  });
}

export function useDeleteGarageItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (item: GarageItem) => {
      const { data, error } = await supabase.from('garage_items').delete().eq('id', item.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can delete from storage.');
      if (item.photo_path) {
        const { count } = await supabase.from('garage_items').select('id', { count: 'exact', head: true }).eq('photo_path', item.photo_path);
        if (!count) await supabase.storage.from(BUCKET).remove([item.photo_path]);
      }
    },
    onSuccess: () => invalidate(qc),
  });
}

export function useGarageTake() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, qty, jobSiteId }: { itemId: string; qty: number; jobSiteId: string | null }) => {
      const { error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ error: { message: string } | null }>)('garage_take', { p_item: itemId, p_qty: qty, p_job_site: jobSiteId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => invalidate(qc),
  });
}

async function invokeAi<T>(fn: 'plan-ai' | 'storage-scan', body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const j = ctx ? await ctx.json().catch(() => null) : null;
    throw new Error(j?.error || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export interface ScannedItem { name: string; unit: string; count: number; category: string }

/** A photo of an item or a shelf -> what is on it. */
export function useGarageScan() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    onSettled: () => void qc.invalidateQueries({ queryKey: ['demo-photos-left'] }),
    mutationFn: async (photo: File): Promise<ScannedItem[]> => {
      const r = await invokeAi<{ items: Partial<ScannedItem>[] }>('storage-scan', { company_id: companyId, image: await toBase64(photo), image_mime: photo.type || 'image/jpeg' });
      return (r.items ?? []).map((i) => ({
        name: String(i.name ?? '').slice(0, 120), unit: String(i.unit ?? 'each').slice(0, 60),
        count: Math.max(0, Math.round(Number(i.count) || 1)),
        category: GARAGE_CATEGORIES.includes(String(i.category)) ? String(i.category) : 'Other',
      })).filter((i) => i.name);
    },
  });
}

export function useGarageAsk() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: (question: string) => invokeAi<{ item_ids: string[]; answer: string }>('plan-ai', { action: 'garage_ask', company_id: companyId, question }),
  });
}
