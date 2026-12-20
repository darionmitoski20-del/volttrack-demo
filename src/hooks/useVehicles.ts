import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';
import type {
  Vehicle, VehicleDoc, VehicleDocKind, VehicleExpense, VehicleExpenseKind, VehicleIssue, VehicleService,
} from '@/lib/database.types';

const BUCKET = 'vehicle-files';

// ---------------------------------------------------------------- status (dates, oil change)

export type Tone = 'red' | 'amber' | 'green';
export interface VehicleFlag { key: string; tone: Tone; text: string; days?: number }

const DAY = 86400000;
export const daysUntil = (iso: string, today = new Date()) => {
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.round((new Date(y!, (m ?? 1) - 1, d ?? 1).getTime() - t) / DAY);
};
const toneFor = (days: number): Tone => (days <= 7 ? 'red' : days <= 30 ? 'amber' : 'green');
export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export interface OilInfo { lastDate: string | null; lastMiles: number | null; latestMiles: number | null; dueMiles: number | null; dueDate: string | null }

/** Last oil change and last known odometer, from the service history. */
export function oilInfo(v: Vehicle, services: VehicleService[]): OilInfo {
  const mine = services.filter((s) => s.vehicle_id === v.id);
  const oil = mine.filter((s) => s.is_oil_change).sort((a, b) => b.service_date.localeCompare(a.service_date))[0];
  const latestMiles = mine.reduce<number | null>((m, s) => (s.odometer != null && (m == null || s.odometer > m) ? s.odometer : m), null);
  let dueDate: string | null = null;
  if (oil) {
    const d = new Date(`${oil.service_date}T12:00:00`);
    d.setMonth(d.getMonth() + v.oil_interval_months);
    dueDate = d.toISOString().slice(0, 10);
  }
  return {
    lastDate: oil?.service_date ?? null,
    lastMiles: oil?.odometer ?? null,
    latestMiles,
    dueMiles: oil?.odometer != null ? oil.odometer + v.oil_interval_mi : null,
    dueDate,
  };
}

/** Everything that is due within 30 days (red at 7 or less), plus open problems. */
export function vehicleFlags(v: Vehicle, services: VehicleService[], issues: VehicleIssue[] = []): VehicleFlag[] {
  const out: VehicleFlag[] = [];
  for (const i of issues.filter((x) => x.vehicle_id === v.id && x.status === 'open')) {
    out.push({ key: `issue${i.id}`, tone: 'red', text: `Problem: ${i.note.length > 40 ? `${i.note.slice(0, 40)}…` : i.note}` });
  }
  const dates: [string, string | null][] = [['Registration', v.reg_expires], ['Insurance', v.ins_expires], ['Inspection', v.insp_expires]];
  for (const [label, iso] of dates) {
    if (!iso) continue;
    const days = daysUntil(iso);
    if (days > 30) continue;
    out.push({ key: label, tone: toneFor(days), days, text: days < 0 ? `${label} expired` : days === 0 ? `${label} expires today` : `${label} in ${days} day${days === 1 ? '' : 's'}` });
  }
  const oil = oilInfo(v, services);
  const milesLeft = oil.dueMiles != null && oil.latestMiles != null ? oil.dueMiles - oil.latestMiles : null;
  const daysLeft = oil.dueDate ? daysUntil(oil.dueDate) : null;
  if ((milesLeft != null && milesLeft <= 0) || (daysLeft != null && daysLeft < 0)) out.push({ key: 'oil', tone: 'red', text: 'Oil change overdue', days: daysLeft ?? 0 });
  else if (milesLeft != null && milesLeft < 600) out.push({ key: 'oil', tone: 'amber', text: `Oil change in ${milesLeft.toLocaleString()} mi` });
  else if (daysLeft != null && daysLeft <= 30) out.push({ key: 'oil', tone: toneFor(daysLeft), days: daysLeft, text: `Oil change in ${daysLeft} day${daysLeft === 1 ? '' : 's'}` });
  const rank = { red: 0, amber: 1, green: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

// ---------------------------------------------------------------- reads

/** Owner: all vans of the company. Driver: only their own (RLS). */
export function useVehicles() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['vehicles', companyId],
    queryFn: async (): Promise<(Vehicle & { driver: { full_name: string } | null })[]> => {
      const { data, error } = await supabase.from('vehicles')
        .select('*, driver:profiles!vehicles_driver_id_fkey(full_name)')
        .eq('company_id', companyId).order('name');
      if (error) throw error;
      return data as never;
    },
  });
}

export function useVehicleServices() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['vehicle-services', companyId],
    queryFn: async (): Promise<VehicleService[]> => {
      const { data, error } = await supabase.from('vehicle_services').select('*')
        .eq('company_id', companyId).order('service_date', { ascending: false }).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

export function useVehicleIssues() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['vehicle-issues', companyId],
    queryFn: async (): Promise<(VehicleIssue & { reporter: { full_name: string } | null })[]> => {
      const { data, error } = await supabase.from('vehicle_issues')
        .select('*, reporter:profiles!vehicle_issues_reported_by_fkey(full_name)')
        .eq('company_id', companyId).order('created_at', { ascending: false });
      if (error) throw error;
      return data as never;
    },
  });
}

export function useVehicleExpenses(vehicleId?: string) {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['vehicle-expenses', companyId, vehicleId],
    enabled: !!vehicleId,
    queryFn: async (): Promise<VehicleExpense[]> => {
      const { data, error } = await supabase.from('vehicle_expenses').select('*')
        .eq('vehicle_id', vehicleId!).order('expense_date', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/** Owner only (RLS). */
export function useVehicleDocs(vehicleId?: string) {
  return useQuery({
    queryKey: ['vehicle-docs', vehicleId],
    enabled: !!vehicleId,
    queryFn: async (): Promise<VehicleDoc[]> => {
      const { data, error } = await supabase.from('vehicle_docs').select('*')
        .eq('vehicle_id', vehicleId!).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
}

/** Short-lived link to a private file (receipt, photo, document). */
export async function vehicleFileUrl(path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(path, 600);
  return data?.signedUrl ?? null;
}

export async function uploadVehicleFile(vehicleId: string, folder: 'docs' | 'files', file: File, label: string): Promise<string> {
  const ext = file.type === 'application/pdf' ? 'pdf' : 'jpg';
  const path = `${folder}/${vehicleId}/${Date.now()}-${label}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg' });
  if (error) throw new Error(`The photo could not be stored (${error.message})`);
  return path;
}

// ---------------------------------------------------------------- writes

const invalidateAll = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ['vehicles', 'vehicle-services', 'vehicle-issues', 'vehicle-expenses', 'vehicle-docs']) void qc.invalidateQueries({ queryKey: [k] });
};

export type VehicleInput = Pick<Vehicle,
  'name' | 'make_model' | 'year' | 'plate' | 'vin' | 'driver_id' | 'reg_expires' | 'ins_expires' | 'insp_expires' | 'oil_interval_mi' | 'oil_interval_months' | 'notes'>;

export function useSaveVehicle() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: Partial<VehicleInput> }) => {
      if (id) {
        const { data, error } = await supabase.from('vehicles').update(input as never).eq('id', id).select('id');
        if (error) throw error;
        if (!data?.length) throw new Error('Only the owner can change vans.');
        return id;
      }
      const { data, error } = await supabase.from('vehicles').insert({ ...input, company_id: companyId } as never).select('id').single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

/** Deletes the van with everything: history, costs, documents, problems and their files. */
export function useDeleteVehicle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      for (const folder of ['docs', 'files']) {
        const { data: list } = await supabase.storage.from(BUCKET).list(`${folder}/${id}`, { limit: 1000 });
        if (list?.length) await supabase.storage.from(BUCKET).remove(list.map((f) => `${folder}/${id}/${f.name}`));
      }
      const { data, error } = await supabase.from('vehicles').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can delete a van.');
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useAddVehicleService() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (s: { vehicleId: string; date: string; work: string; isOil: boolean; odometer: number | null; shop: string; cost: number | null; receiptPath: string | null; odometerPath: string | null }) => {
      const { error } = await supabase.from('vehicle_services').insert({
        vehicle_id: s.vehicleId, company_id: companyId, service_date: s.date, work: s.work, is_oil_change: s.isOil,
        odometer: s.odometer, shop: s.shop || null, cost: s.cost, receipt_path: s.receiptPath, odometer_path: s.odometerPath, added_by: userId,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useDeleteVehicleService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('vehicle_services').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can delete service records.');
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useAddVehicleExpense() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (e: { vehicleId: string; kind: VehicleExpenseKind; date: string; amount: number; gallons?: number | null; vendor?: string; receiptPath?: string | null }) => {
      const { error } = await supabase.from('vehicle_expenses').insert({
        vehicle_id: e.vehicleId, company_id: companyId, kind: e.kind, expense_date: e.date, amount: e.amount,
        gallons: e.gallons ?? null, vendor: e.vendor || null, receipt_path: e.receiptPath ?? null, added_by: userId,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useDeleteVehicleExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('vehicle_expenses').delete().eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can delete costs.');
    },
    onSuccess: () => invalidateAll(qc),
  });
}

/** Owner: store a document photo and (optionally) update the van's date for it. */
export function useAddVehicleDoc() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (d: { vehicleId: string; kind: VehicleDocKind; filePath: string; expires: string | null }) => {
      const { error } = await supabase.from('vehicle_docs').insert({ vehicle_id: d.vehicleId, company_id: companyId, kind: d.kind, file_path: d.filePath, expires: d.expires } as never);
      if (error) throw error;
      const col = d.kind === 'registration' ? 'reg_expires' : d.kind === 'insurance' ? 'ins_expires' : d.kind === 'inspection' ? 'insp_expires' : null;
      if (col && d.expires) {
        const { error: e2 } = await supabase.from('vehicles').update({ [col]: d.expires } as never).eq('id', d.vehicleId);
        if (e2) throw e2;
      }
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useDeleteVehicleDoc() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (doc: VehicleDoc) => {
      await supabase.storage.from(BUCKET).remove([doc.file_path]);
      const { error } = await supabase.from('vehicle_docs').delete().eq('id', doc.id);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useReportVehicleIssue() {
  const { companyId, userId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (i: { vehicleId: string; note: string; photoPath: string | null }) => {
      const { error } = await supabase.from('vehicle_issues').insert({ vehicle_id: i.vehicleId, company_id: companyId, note: i.note, photo_path: i.photoPath, reported_by: userId } as never);
      if (error) throw error;
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useSetIssueFixed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from('vehicle_issues').update({ status: 'fixed', fixed_at: new Date().toISOString() } as never).eq('id', id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the owner can close a problem.');
    },
    onSuccess: () => invalidateAll(qc),
  });
}

// ---------------------------------------------------------------- AI scan

export type ScanKind = 'document' | 'service' | 'fuel' | 'odometer';
export interface VehicleScan {
  type?: VehicleDocKind | null; plate?: string | null; vin?: string | null; make_model?: string | null; year?: number | null; expires?: string | null;
  shop?: string | null; date?: string | null; work?: string | null; is_oil_change?: boolean | null; cost?: number | null; odometer?: number | null;
  vendor?: string | null; gallons?: number | null; price_per_gal?: number | null; total?: number | null;
}

export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function useVehicleScan() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: async ({ kind, files }: { kind: ScanKind; files: File[] }): Promise<VehicleScan> => {
      const payload = await Promise.all(files.map(async (f) => ({ data: await toBase64(f), mime: f.type || 'image/jpeg' })));
      const { data, error } = await supabase.functions.invoke('plan-ai', { body: { action: 'vehicle_scan', company_id: companyId, kind, files: payload } });
      if (error) {
        const ctx = (error as { context?: Response }).context;
        const msg = ctx ? await ctx.json().then((j) => j?.error).catch(() => null) : null;
        throw new Error(msg || error.message);
      }
      if (data?.error) throw new Error(data.error);
      return (data.scan ?? {}) as VehicleScan;
    },
  });
}

// ---------------------------------------------------------------- package

/** Vehicles are in Pro and Business. No billing row yet (trial / not set up) = allowed. */
export function useVehiclesAllowed() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['billing-plan', companyId],
    queryFn: async (): Promise<boolean> => {
      const { data } = await supabase.from('company_billing').select('plan').eq('company_id', companyId).maybeSingle();
      const plan = (data as { plan?: string } | null)?.plan;
      return !plan || plan === 'pro' || plan === 'business';
    },
  });
}
