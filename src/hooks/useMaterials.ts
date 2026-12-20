import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';
import type { Material, MaterialCategory } from '@/lib/database.types';

/** All materials for the company. */
export function useMaterials(jobSiteId?: string) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['materials', companyId, jobSiteId],
    queryFn: async (): Promise<(Material & { profile: { full_name: string } })[]> => {
      let q = supabase
        .from('materials')
        .select('*, profile:added_by(full_name)')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false });
      if (jobSiteId) q = q.eq('job_site_id', jobSiteId);
      const { data, error } = await q;
      if (error) throw error;
      return data as any;
    },
  });
}

/** Material categories for the company. */
export function useMaterialCategories() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['material-categories', companyId],
    queryFn: async (): Promise<MaterialCategory[]> => {
      const { data, error } = await supabase
        .from('material_categories')
        .select('*')
        .eq('company_id', companyId)
        .order('name');
      if (error) throw error;
      return data;
    },
  });
}

/** Add a new material. */
export function useAddMaterial() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      jobSiteId: string;
      categoryName: string;
      name: string;
      description?: string;
      quantity: number;
      unit: string;
      price?: number;
      photoUrl?: string;
      receiptUrl?: string;
      clockIn: string;
      clockOut?: string;
    }) => {
      const { data, error } = await supabase
        .from('materials')
        .insert([
          {
            company_id: companyId,
            job_site_id: input.jobSiteId,
            added_by: userId,
            category_name: input.categoryName,
            name: input.name,
            description: input.description || null,
            quantity: input.quantity,
            unit: input.unit,
            price: input.price || null,
            photo_url: input.photoUrl || null,
            receipt_url: input.receiptUrl || null,
            clock_in: input.clockIn,
            clock_out: input.clockOut || null,
          },
        ])
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-site'] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-employee'] });
    },
  });
}

/** Update a material. */
export function useUpdateMaterial() {
  const qc = useQueryClient();
  const { companyId } = useCompanyContext();

  return useMutation({
    mutationFn: async (input: { id: string; updates: Partial<Material> }) => {
      const { data, error } = await supabase
        .from('materials')
        .update(input.updates)
        .eq('id', input.id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['materials', companyId] });
    },
  });
}

/** Delete a material. */
export function useDeleteMaterial() {
  const qc = useQueryClient();
  const { companyId } = useCompanyContext();

  return useMutation({
    mutationFn: async (materialId: string) => {
      const { data, error } = await supabase.from('materials').delete().eq('id', materialId).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('You can only delete materials you added.');
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['materials', companyId] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-site', companyId] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-employee', companyId] });
    },
  });
}

/** Create or update a material category. */
export function useUpsertMaterialCategory() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (categoryName: string) => {
      // insert if new (employees may add, not change) and then read it back
      const ins = await supabase
        .from('material_categories')
        .upsert([{ company_id: companyId, name: categoryName }] as never, { onConflict: 'company_id,name', ignoreDuplicates: true });
      if (ins.error) throw ins.error;
      const { data, error } = await supabase
        .from('material_categories')
        .select('*')
        .eq('company_id', companyId)
        .eq('name', categoryName)
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['material-categories', companyId] });
    },
  });
}

/** Get material costs by job site. */
export function useMaterialCostsByJobSite(startDate?: string, endDate?: string) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['material-costs-by-site', companyId, startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_material_costs_by_job_site', {
        p_company: companyId,
        p_start_date: startDate || null,
        p_end_date: endDate || null,
      });
      if (error) throw error;
      return (data || []) as Array<{ job_site_id: string; job_site_name: string; total_cost: number; material_count: number }>;
    },
  });
}

/** Get material costs by employee. */
export function useMaterialCostsByEmployee(startDate?: string, endDate?: string) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['material-costs-by-employee', companyId, startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_material_costs_by_employee', {
        p_company: companyId,
        p_start_date: startDate || null,
        p_end_date: endDate || null,
      });
      if (error) throw error;
      return (data || []) as Array<{ employee_id: string; employee_name: string; total_cost: number; material_count: number }>;
    },
  });
}

export interface ReceiptItem {
  name?: string; sku?: string | null; quantity?: number | null; unit?: string | null;
  unit_price?: number | null; line_total?: number | null; category?: string | null;
}
export interface ReceiptRead {
  store?: string | null; date?: string | null; receipt_no?: string | null;
  subtotal?: number | null; tax?: number | null; total?: number | null; items: ReceiptItem[];
}

/** AI reads a receipt photo / PDF (base64) and returns its lines. */
export function useParseReceipt() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: async ({ data: b64, mime }: { data: string; mime: string }): Promise<ReceiptRead> => {
      const { data, error } = await supabase.functions.invoke('plan-ai', {
        body: { action: 'parse_receipt', company_id: companyId, data: b64, mime },
      });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? await ctx.json().then((j) => j?.error).catch(() => null) : null;
        throw new Error(msg || error.message);
      }
      if (data?.error) throw new Error(data.error);
      return data.receipt as ReceiptRead;
    },
  });
}

/** Saves several materials at once (lines of one receipt). Missing categories are created. */
export function useAddMaterialsBulk() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ jobSiteId, receiptUrl, note, rows }: {
      jobSiteId: string; receiptUrl: string | null; note: string;
      rows: { name: string; categoryName: string; quantity: number; unit: string; price: number | null }[];
    }) => {
      if (!rows.length) return;
      const cats = [...new Set(rows.map((r) => r.categoryName))];
      await supabase.from('material_categories').upsert(cats.map((name) => ({ company_id: companyId, name })) as never, { onConflict: 'company_id,name', ignoreDuplicates: true });
      const now = new Date().toISOString();
      const { error } = await supabase.from('materials').insert(rows.map((r) => ({
        company_id: companyId, job_site_id: jobSiteId, added_by: userId,
        category_name: r.categoryName, name: r.name, description: note || null,
        quantity: r.quantity, unit: r.unit, price: r.price && r.price > 0 ? r.price : null,
        photo_url: null, receipt_url: receiptUrl, clock_in: now,
      })) as never);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['materials'] });
      void qc.invalidateQueries({ queryKey: ['material-categories'] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-site'] });
      void qc.invalidateQueries({ queryKey: ['material-costs-by-employee'] });
    },
  });
}

/** Was a receipt with this number already saved (any job site)? */
export async function receiptAlreadySaved(companyId: string, receiptNo: string): Promise<number> {
  if (!receiptNo.trim()) return 0;
  const { count } = await supabase.from('materials').select('id', { count: 'exact', head: true })
    .eq('company_id', companyId).ilike('description', `%#${receiptNo.trim()}%`);
  return count ?? 0;
}
