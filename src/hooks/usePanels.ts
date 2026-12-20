import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Panel, PanelBreaker, PanelLink } from '@/lib/database.types';
import { useCompanyContext } from './useCompanyContext';

export const SYSTEMS: { id: string; phases: string[] }[] = [
  { id: '120/240V 1Ø 3W', phases: ['A', 'B'] },
  { id: '208Y/120V 3Ø 4W', phases: ['A', 'B', 'C'] },
  { id: '480Y/277V 3Ø 4W', phases: ['A', 'B', 'C'] },
  { id: '240V 3Ø Δ', phases: ['A', 'B', 'C'] },
];
export const SPACES = [12, 20, 24, 30, 42, 54, 66, 84];
export const BRANDS = ['Siemens', 'Square D', 'Eaton', 'GE / ABB', 'Leviton', 'Other'];
export const AMPS = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225];
/** Breaker types and the colour of their test button on the drawing. */
export const BREAKER_TYPES: Record<string, string> = {
  Standard: '', GFCI: '#e8e3cf', AFCI: '#3b82f6', 'Dual function': '#a855f7', 'Shunt trip': '#ef4444', Spare: '', Space: '',
};

export type PanelWithBreakers = Panel & { breakers: PanelBreaker[] };

export const phaseOf = (system: string, n: number) => {
  const ph = SYSTEMS.find((s) => s.id === system)?.phases ?? ['A', 'B', 'C'];
  return ph[Math.floor((n - 1) / 2) % ph.length]!;
};

/** The breaker that covers space n (a 2- or 3-pole breaker takes n, n+2, n+4). */
export function breakerAt(breakers: PanelBreaker[], n: number): PanelBreaker | undefined {
  return breakers.find((b) => (n - b.n) % 2 === 0 && n >= b.n && n < b.n + 2 * b.poles);
}

export const circuitLabel = (b: PanelBreaker) => (b.poles > 1 ? `${b.n}–${b.n + 2 * (b.poles - 1)}` : `${b.n}`);

export function usePanels(jobSiteId: string) {
  return useQuery({
    queryKey: ['panels', jobSiteId],
    queryFn: async (): Promise<PanelWithBreakers[]> => {
      const { data, error } = await supabase
        .from('panels')
        .select('*, breakers:panel_breakers(*)')
        .eq('job_site_id', jobSiteId)
        .order('name');
      if (error) throw error;
      return ((data ?? []) as unknown as PanelWithBreakers[]).map((p) => ({ ...p, breakers: [...p.breakers].sort((a, b) => a.n - b.n) }));
    },
    enabled: Boolean(jobSiteId),
  });
}

export function usePanelLinks(jobSiteId: string) {
  return useQuery({
    queryKey: ['panel-links', jobSiteId],
    queryFn: async (): Promise<PanelLink[]> => {
      const { data, error } = await supabase.from('panel_links').select('*').eq('job_site_id', jobSiteId);
      if (error) throw error;
      return (data ?? []) as PanelLink[];
    },
    enabled: Boolean(jobSiteId),
  });
}

function useDone() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['panels'] });
    void qc.invalidateQueries({ queryKey: ['panel-links'] });
  };
}

export type PanelInput = Pick<Panel, 'name' | 'system' | 'spaces' | 'main' | 'brand' | 'location'>;

export function useSavePanel(jobSiteId: string) {
  const { companyId, userId } = useCompanyContext();
  const done = useDone();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: PanelInput }): Promise<string> => {
      if (id) {
        const { error } = await supabase.from('panels').update(input as never).eq('id', id);
        if (error) throw error;
        return id;
      }
      const { data, error } = await supabase
        .from('panels')
        .insert({ ...input, company_id: companyId, job_site_id: jobSiteId, created_by: userId } as never)
        .select('id')
        .single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: done,
  });
}

export function useDeletePanel() {
  const done = useDone();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('panels').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: done,
  });
}

export type BreakerInput = Pick<PanelBreaker, 'n' | 'poles' | 'amps' | 'type' | 'description' | 'room' | 'brand' | 'model'>;

export function useSaveBreaker() {
  const { companyId, userId } = useCompanyContext();
  const done = useDone();
  return useMutation({
    mutationFn: async ({ panelId, id, input }: { panelId: string; id?: string; input: BreakerInput }) => {
      const row = { ...input, updated_by: userId, updated_at: new Date().toISOString() };
      const { error } = id
        ? await supabase.from('panel_breakers').update(row as never).eq('id', id)
        : await supabase.from('panel_breakers').insert({ ...row, company_id: companyId, panel_id: panelId } as never);
      if (error) throw error;
    },
    onSuccess: done,
  });
}

export function useDeleteBreaker() {
  const done = useDone();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('panel_breakers').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: done,
  });
}

/** Ties plan devices to a breaker (or unties them with breakerId null). One device has one breaker. */
export function useLinkDevices(jobSiteId: string) {
  const { companyId, userId } = useCompanyContext();
  const done = useDone();
  return useMutation({
    mutationFn: async ({ uids, breakerId }: { uids: string[]; breakerId: string | null }) => {
      if (!uids.length) return;
      const del = await supabase.from('panel_links').delete().eq('job_site_id', jobSiteId).in('item_uid', uids);
      if (del.error) throw del.error;
      if (!breakerId) return;
      const { error } = await supabase.from('panel_links').insert(
        uids.map((u) => ({ company_id: companyId, job_site_id: jobSiteId, breaker_id: breakerId, item_uid: u, created_by: userId })) as never,
      );
      if (error) throw error;
    },
    onSuccess: done,
  });
}

// ---- panels from the AI report's panel schedules ----------------------------------

interface AiCircuit { ckt?: string | number | null; description?: string | null; breaker?: string | number | null; wire?: string | null }
export interface AiPanel { name?: string | null; voltage?: string | null; main?: string | null; location?: string | null; circuits?: AiCircuit[] | null }

function systemFrom(v: string | null | undefined): string {
  v = String(v ?? '');
  if (/480|277/.test(v)) return '480Y/277V 3Ø 4W';
  if (/208/.test(v)) return '208Y/120V 3Ø 4W';
  if (/240/.test(v) && /3\s*(ph|Ø|φ)|delta|Δ/i.test(v)) return '240V 3Ø Δ';
  if (/240/.test(v)) return '120/240V 1Ø 3W';
  return '208Y/120V 3Ø 4W';
}

/** "20/1", "20A 1P", "2P-30A", "30" → amps and poles. */
function breakerFrom(raw: string | number | null | undefined): { amps: number; poles: number } {
  const s = String(raw ?? '');
  const p = s.match(/(\d)\s*P\b/i) ?? s.match(/\/\s*(\d)\b/);
  const a = s.match(/(\d{2,4})\s*A?\s*(?:\/|$|\s|-|AT)/i) ?? s.match(/(\d{2,4})/);
  const amps = a ? Number(a[1]) : 20;
  const poles = p ? Math.min(3, Math.max(1, Number(p[1]))) : 1;
  return { amps: amps >= 10 && amps <= 4000 ? amps : 20, poles };
}

export function breakersFromAi(panel: AiPanel): { spaces: number; system: string; rows: BreakerInput[] } {
  const rows: BreakerInput[] = [];
  const taken = new Set<number>();
  for (const c of panel.circuits ?? []) {
    if (!c) continue;
    const nums = String(c?.ckt ?? '').match(/\d+/g)?.map(Number) ?? [];
    const n = nums[0];
    if (!n || taken.has(n)) continue;
    const br = breakerFrom(c.breaker);
    const poles = nums.length > 1 ? Math.min(3, nums.length) : br.poles;
    const desc = String(c.description ?? '').trim();
    const spare = /^spare$/i.test(desc), space = /^space$/i.test(desc);
    rows.push({
      n, poles, amps: br.amps, type: spare ? 'Spare' : space ? 'Space' : /gfci|gfi/i.test(desc + String(c.breaker ?? '')) ? 'GFCI' : 'Standard',
      description: spare || space ? null : desc || null, room: null, brand: null, model: null,
    });
    for (let i = 0; i < poles; i++) taken.add(n + 2 * i);
  }
  const max = Math.max(0, ...[...taken]);
  const spaces = Math.min(120, SPACES.find((s) => s >= max) ?? Math.ceil(max / 2) * 2);
  return { spaces, system: systemFrom(panel.voltage), rows };
}

/** The panel schedules in the newest AI plan report of the job site. */
export function useAiPanels(jobSiteId: string) {
  return useQuery({
    queryKey: ['ai-panels', jobSiteId],
    queryFn: async (): Promise<AiPanel[]> => {
      const { data, error } = await supabase
        .from('plan_ai_pages')
        .select('result, updated_at')
        .eq('job_site_id', jobSiteId)
        .eq('page', 0)
        .eq('status', 'done')
        .order('updated_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      const r = (data?.[0]?.result ?? {}) as { electrical?: { panels?: AiPanel[] }; panels?: AiPanel[] };
      return (r.electrical?.panels ?? r.panels ?? []).filter((p) => p.name);
    },
    enabled: Boolean(jobSiteId),
  });
}

export function useImportAiPanels(jobSiteId: string) {
  const { companyId, userId } = useCompanyContext();
  const done = useDone();
  return useMutation({
    mutationFn: async (list: AiPanel[]): Promise<number> => {
      let made = 0;
      for (const p of list) {
        const { spaces, system, rows } = breakersFromAi(p);
        const ins = await supabase
          .from('panels')
          .insert({
            company_id: companyId, job_site_id: jobSiteId, created_by: userId, source: 'plan',
            name: String(p.name ?? 'Panel').slice(0, 40), system, spaces, main: p.main ? String(p.main).slice(0, 80) : null, brand: null, location: p.location ? String(p.location) : null,
          } as never)
          .select('id')
          .single();
        if (ins.error) throw ins.error;
        const pid = (ins.data as { id: string }).id;
        if (rows.length) {
          const { error } = await supabase.from('panel_breakers').insert(
            rows.filter((r) => r.n <= spaces).map((r) => ({ ...r, company_id: companyId, panel_id: pid, updated_by: userId })) as never,
          );
          if (error) throw error;
        }
        made++;
      }
      return made;
    },
    onSuccess: done,
  });
}
