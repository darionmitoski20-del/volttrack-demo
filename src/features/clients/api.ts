import { supabase } from '@/lib/supabase';

/** What the server says about this company's access. null = not a client company (for example the public demo). */
export interface ClientAccess {
  company: string;
  role: 'owner' | 'employee';
  status: 'trial' | 'paid' | 'expired' | 'off';
  locked: boolean;
  demo: boolean;
  // owner only
  company_id?: string;
  reason?: 'off' | 'payment' | 'trial';
  plan?: string;
  amount?: number;
  full_price?: number;
  ends_at?: string | null;
  locks_at?: string | null;
}
export interface ClientLink { company: string; role: 'owner' | 'employee'; demo: boolean }
type Row = Record<string, string | number | null>;
export interface ClientExport { company: string; hours: Row[]; materials: Row[] }

export const CONTACT_EMAIL = 'contact@volttracking.app';

export async function clientRpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data as T;
}

async function callFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    // The function's own words are in the response body.
    const own = await (error as { context?: Response }).context?.json?.().catch(() => null) as { error?: string } | null | undefined;
    throw new Error(own?.error ?? 'No connection. Please try again.');
  }
  return data as T;
}
/** Name + PIN of a real company's people (function client-login). */
export const callLogin = <T,>(body: Record<string, unknown>) => callFunction<T>('client-login', body);

/** Made-up company: marks the month as paid and returns true. Real company: goes to Stripe's page and returns false. */
export async function payNow(access: ClientAccess): Promise<boolean> {
  if (access.demo) { await clientRpc('client_pay_demo'); return true; }
  const { url } = await callFunction<{ url: string }>('billing', { action: 'checkout', company_id: await myCompany(), return_url: `${window.location.origin}/app` });
  window.location.assign(url);
  return false;
}
/** Back from Stripe: the payment is saved right away, without waiting for Stripe's own message to our server. */
export async function confirmPayment(): Promise<boolean> {
  const params = new URLSearchParams(window.location.search);
  const session = params.get('session_id');
  if (!params.has('billing')) return false;
  window.history.replaceState(null, '', window.location.pathname);
  if (params.get('billing') !== 'success' || !session) return false;
  await callFunction('billing', { action: 'sync', company_id: await myCompany(), session_id: session });
  return true;
}
async function myCompany(): Promise<string> {
  const id = (await clientRpc<ClientAccess | null>('client_access'))?.company_id;
  if (!id) throw new Error('Please open your company link again.');
  return id;
}
export const linkUrl = (token: string) => `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/c/${token}`;

/** Never stops the app from opening: if the question fails, the server rules still decide what can be seen. */
export async function loadAccess(): Promise<ClientAccess | null> {
  try { return await clientRpc<ClientAccess | null>('client_access'); } catch { return null; }
}

const KEY = 'volttrack-client-link';
export function savedLink(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export function saveLink(token: string | null) {
  try { if (token) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY); } catch { /* storage off: fine */ }
}

export const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
/** "Dec 31", with the year only when it is not this year. */
export const day = (s: string | null | undefined) => {
  if (!s) return '';
  const d = new Date(s);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
/** Whole days until a date, rounded up: "ends in 3 days". */
export const daysLeft = (s: string) => Math.ceil((new Date(s).getTime() - Date.now()) / 86_400_000);
export const daysText = (n: number) => (n === 1 ? '1 day' : `${n} days`);
