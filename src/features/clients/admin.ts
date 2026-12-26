import { createClient, type Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import { day, daysLeft, daysText } from './api';

// A sign-in of its own: opening the admin panel must not sign this browser out of the app, and the other way round.
export const adminDb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: 'volttrack-desk', flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export type Status = 'trial' | 'paid' | 'expired' | 'off';
export interface Payment { id: string; paid_at: string; amount: number; method: string; plan: string; period_start: string; period_end: string; source: 'manual' | 'stripe' | 'demo' }
export interface Client {
  id: string; company: string; contact: string; email: string; phone: string | null; plan: string; price: number; status: Status; locked: boolean;
  ends_at: string | null; locks_at: string | null; trial_started_at: string | null; trial_days: number; paid_until: string | null; discount: number; next_amount: number;
  owner_token: string; crew_token: string; last_seen_at: string | null; created_at: string; workers: number; payments: Payment[];
}
export interface TrialRequest { id: string; created_at: string; name: string; email: string; company: string | null; phone: string | null; crew: string | null; plan: string | null; can_approve: boolean }
export interface AdminEvent { id: string; account_id: string | null; audience: 'admin' | 'client'; kind: string; title: string; message: string; read_at: string | null; created_at: string }
export interface Overview { demo: boolean; clients: Client[]; requests: TrialRequest[]; events: AdminEvent[]; unread: number; month_income: number }

export async function adminRpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminDb.rpc(name, args);
  if (error) throw error;
  return data as T;
}

/** The administrator's session and everything the panel shows. */
export function useDesk() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [data, setData] = useState<Overview | null>(null);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    void adminDb.auth.getSession().then(({ data: d }) => { if (on) setSession(d.session); });
    const { data: sub } = adminDb.auth.onAuthStateChange((_e, s) => { if (on) setSession(s); });
    return () => { on = false; sub.subscription.unsubscribe(); };
  }, []);

  const userId = session?.user.id;
  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setData(await adminRpc<Overview>('admin_overview'));
      setRefused(false);
      setError(null);
    } catch (e) {
      if ((e as { code?: string }).code === '42501') { setRefused(true); setData(null); } else setError(errorMessage(e, 'Could not load. Check your connection.'));
    }
  }, [userId]);

  useEffect(() => {
    void load();
    const seen = () => { if (document.visibilityState === 'visible') void load(); };
    const t = setInterval(seen, 60_000);
    document.addEventListener('visibilitychange', seen);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); };
  }, [load]);

  const signIn = useCallback(async () => {
    const { error: e } = await adminDb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname, queryParams: { prompt: 'select_account' } },
    });
    if (e) setError(errorMessage(e));
  }, []);
  const signOut = useCallback(async () => { await adminDb.auth.signOut(); setData(null); setRefused(false); }, []);

  return { session, data, refused, error, load, signIn, signOut };
}

export function ago(s: string | null): string {
  if (!s) return 'Never';
  const m = Math.floor((Date.now() - new Date(s).getTime()) / 60_000);
  if (m < 2) return 'Just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ago`;
  return `${daysText(Math.floor(m / 1440))} ago`;
}

/** The one line that matters about a company right now. */
export function standing(c: Client): string {
  if (c.status === 'off') return 'You turned it off';
  if (!c.ends_at) return 'Has not opened the app yet';
  if (c.status === 'expired') {
    const what = c.paid_until ? 'Payment late' : 'Trial ended';
    if (c.locked || !c.locks_at) return `${what}, app is off`;
    return `${what}, turns off ${day(c.locks_at)}`;
  }
  const n = Math.max(1, daysLeft(c.ends_at));
  return c.status === 'paid' ? `Paid until ${day(c.ends_at)}` : `${daysText(n)} left`;
}
