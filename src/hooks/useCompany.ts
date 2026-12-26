import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Company } from '@/lib/database.types';
import { useCompanyContext } from './useCompanyContext';

export function useCompany() {
  const { companyId } = useCompanyContext();
  return useQuery({
    queryKey: ['company', companyId],
    queryFn: async (): Promise<Company> => {
      const { data, error } = await supabase
        .from('companies')
        .select('*')
        .eq('id', companyId)
        .single();
      if (error) throw error;
      return data;
    },
  });
}

export interface CompanyUpdate {
  name: string;
  timezone: string;
  address: string | null;
  email?: string | null;
  address_line?: string | null;
  city?: string | null;
  postal_code?: string | null;
  phone: string | null;
  auto_submit_day?: number | null;
  auto_submit_hour?: number | null;
  logo_url?: string | null;
  ot_multiplier?: number;
  overtime_alert_hours?: number;
}

/** Owner sets the company's mounting height for a device type (used when a plan does not give one). */
export function useSetMountStandard() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ current, key, height }: { current: Record<string, string>; key: string; height: string }) => {
      const next = { ...current };
      if (height.trim()) next[key] = height.trim();
      else delete next[key];
      const { error } = await supabase.from('companies').update({ mount_standards: next } as never).eq('id', companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
  });
}

export function useUpdateCompany() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CompanyUpdate): Promise<Company> => {
      const { data, error } = await supabase
        .from('companies')
        .update(input)
        .eq('id', companyId)
        .select('*')
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
  });
}

/** Uploads a cropped logo image to the public company-logos bucket, returns its public URL. */
export function useUploadCompanyLogo() {
  const { companyId } = useCompanyContext();
  return useMutation({
    mutationFn: async (file: Blob): Promise<string> => {
      const path = `${companyId}/logo-${Date.now()}.png`;
      const { error } = await supabase.storage
        .from('company-logos')
        .upload(path, file, { contentType: 'image/png', upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from('company-logos').getPublicUrl(path);
      return data.publicUrl;
    },
  });
}

/**
 * Bids comes only with the Business plan. Companies on another plan (and the demo) do not see it anywhere.
 * included = the plan has it. enabled = the plan has it and the owner did not turn it off in Settings.
 */
export function useBidsAccess(): { included: boolean; enabled: boolean; loading: boolean } {
  const { companyId } = useCompanyContext();
  const company = useCompany();
  const plan = useQuery({
    queryKey: ['billing-plan', companyId],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase.from('company_billing').select('plan, status').eq('company_id', companyId).maybeSingle();
      if (error) throw error;
      const b = data as { plan: string; status: string } | null;
      return b && ['active', 'trialing', 'past_due'].includes(b.status) ? b.plan : null;
    },
  });
  const included = plan.data === 'business';
  return { included, enabled: included && company.data?.bids_enabled !== false, loading: plan.isLoading || company.isLoading };
}

export const useBidsEnabled = (): boolean => useBidsAccess().enabled;

/** Owner turns the Bids feature on or off. */
export function useSetBidsEnabled() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.from('companies').update({ bids_enabled: enabled } as never).eq('id', companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
  });
}

/** Is the Pipe Bender feature on for this company? On unless the owner turned it off in Settings. */
export function useBenderEnabled(): boolean {
  const company = useCompany();
  return company.data?.bender_enabled !== false;
}

/** Owner turns the Pipe Bender feature on or off. */
export function useSetBenderEnabled() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.from('companies').update({ bender_enabled: enabled } as never).eq('id', companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
  });
}

/** How the crew records hours: Clock in/out (default) or "Add today's hours". Exactly one. */
export function useTimeMode(): 'clock' | 'manual' {
  const company = useCompany();
  return company.data?.time_mode === 'manual' ? 'manual' : 'clock';
}

export function useSetTimeMode() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (mode: 'clock' | 'manual') => {
      const { error } = await supabase.from('companies').update({ time_mode: mode } as never).eq('id', companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['company', companyId] });
    },
  });
}
