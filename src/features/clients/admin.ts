import { createClient, type Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import { day, daysLeft, daysText } from './api';

// A sign-in of its own: opening the admin panel must not sign this browser out of the app, and the other way round.
export const adminDb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: 'volttrack-desk', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export type Status = 'trial' | 'paid' | 'expired' | 'off';
export interface Payment { id: string; paid_at: string; amount: number; method: string; plan: string; period_start: string; period_end: string; source: 'manual' | 'stripe' | 'demo' }
export interface Usage { sites: number; plans: number; crew: number; shifts: number; details: boolean; week_hours: number; week_people: number; last_hours: string | null }
/** US dollars: this month, split by what it was for, and since the start. */
export interface AiCost { month: number; total: number; plans: number; questions: number; ask_volt: number; scans: number }
export interface Client {
  id: string; sample: boolean; company: string; contact: string; email: string; phone: string | null; plan: string; price: number; status: Status; locked: boolean;
  ends_at: string | null; locks_at: string | null; trial_started_at: string | null; trial_days: number; paid_until: string | null; discount: number; next_amount: number;
  owner_token: string; crew_token: string; last_seen_at: string | null; created_at: string; workers: number; usage: Usage; ai: AiCost; payments: Payment[];
}
export interface TrialRequest { id: string; created_at: string; name: string; email: string; company: string | null; phone: string | null; crew: string | null; plan: string | null }
export interface AdminEvent { id: string; account_id: string | null; audience: 'admin' | 'client'; kind: string; title: string; message: string; read_at: string | null; created_at: string }
/** Somebody who gave an email to open the demo. stage: paid = has paid, trial = has a company or asked for a trial, demo = only looked. role none = left the email and went no further. */
export interface DemoEmail { id: string; email: string; role: 'owner' | 'manager' | 'employee' | 'none'; visits: number; first_at: string; last_at: string; opted_out: boolean; phone: string | null; phone_at: string | null; called: boolean; stage: 'demo' | 'trial' | 'paid' }
export interface Overview { demo: boolean; clients: Client[]; requests: TrialRequest[]; events: AdminEvent[]; unread: number; month_income: number }

export async function adminRpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await adminDb.rpc(name, args);
  if (error) throw error;
  return data as T;
}

async function ensureSession() {
  const { data } = await adminDb.auth.getUser();   // the nightly clean-up removes old sessions
  if (data.user) return;
  await adminDb.auth.signOut({ scope: 'local' });
  const { error } = await adminDb.auth.signInAnonymously();
  if (error) throw error;
}

/** The administrator's session and everything the panel shows. */
export function useDesk() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [data, setData] = useState<Overview | null>(null);
  const [emails, setEmails] = useState<DemoEmail[]>([]);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    void adminDb.auth.getSession().then(({ data: d }) => { if (on) setSession(d.session); });
    const { data: sub } = adminDb.auth.onAuthStateChange((_e, s) => { if (on) setSession(s); });
    return () => { on = false; sub.subscription.unsubscribe(); };
  }, []);

  const userId = session?.user.id;
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;   // an older answer must not replace a newer one (asked before / after the password)
    const { data: s } = await adminDb.auth.getSession();
    if (!s.session) return;
    try {
      const fresh = await adminRpc<Overview>('admin_overview');
      if (mine !== turn.current) return;
      setData(fresh);
      // A list of its own: if it fails, the panel still works.
      const list = fresh.demo ? [] : await adminRpc<DemoEmail[]>('admin_demo_emails').catch(() => null);
      if (mine !== turn.current) return;
      if (list) setEmails(list);
      setRefused(false);
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      if ((e as { code?: string }).code === '42501') { setRefused(true); setData(null); } else setError(errorMessage(e, 'Could not load. Check your connection.'));
    }
  }, []);

  useEffect(() => {
    void load();
    const seen = () => { if (document.visibilityState === 'visible') void load(); };
    const t = setInterval(seen, 60_000);
    document.addEventListener('visibilitychange', seen);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); };
  }, [load, userId]);

  /** The session itself is an empty, nameless one; the right password makes the server treat it as the administrator's. */
  const signIn = useCallback(async (user: string, password: string) => {
    setError(null);
    try {
      await ensureSession();
      if (!(await adminRpc<boolean>('admin_login', { p_user: user, p_password: password }))) { setError('Wrong user name or password.'); return; }
      setSession((await adminDb.auth.getSession()).data.session);
      await load();
    } catch (e) { setError(errorMessage(e, 'Could not sign in.')); }
  }, [load]);
  /** One-time code from the setup link: the administrator chooses his own password. */
  const setPassword = useCallback(async (code: string, password: string): Promise<boolean> => {
    setError(null);
    try {
      await ensureSession();
      await adminRpc('admin_set_password', { p_code: code, p_old: null, p_new: password });
      setSession((await adminDb.auth.getSession()).data.session);
      await load();
      return true;
    } catch (e) { setError(errorMessage(e, 'Could not save the password.')); return false; }
  }, [load]);
  const signOut = useCallback(async () => {
    await adminRpc('admin_logout').catch(() => undefined);
    await adminDb.auth.signOut({ scope: 'local' });
    setData(null); setEmails([]); setRefused(false); setError(null);
  }, []);

  return { session, data, emails, refused, error, load, signIn, setPassword, signOut };
}

/** Who may get a sales email: has not paid and did not ask to be left out. */
export const canWrite = (e: DemoEmail) => e.stage !== 'paid' && !e.opted_out;

/** How far this person is, in words. */
export const stageText = (e: DemoEmail) => e.stage === 'paid' ? 'Paid' : e.stage === 'trial' ? 'Trial' : e.role === 'none' ? 'Only left an email' : 'Only saw the demo';

/** Left a number in the demo and nobody has called yet. The newest first. */
export const waiting = (list: DemoEmail[]) => list.filter((e) => e.phone && !e.called).sort((a, b) => b.phone_at!.localeCompare(a.phone_at!));

/** For Excel, Google Sheets or an email program. */
export function emailsCsv(list: DemoEmail[]): string {
  const cell = (v: string | number) => { const t = String(v); const safe = /^[=+\-@]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  return [['Email', 'Phone', 'Stage', 'Opened as', 'Visits', 'First visit', 'Last visit', 'Unsubscribed'],
    ...list.map((e) => [e.email, e.phone ?? '', stageText(e), e.role === 'none' ? 'did not open it' : e.role, e.visits, e.first_at.slice(0, 10), e.last_at.slice(0, 10), e.opted_out ? 'yes' : 'no'])]
    .map((row) => row.map(cell).join(',')).join('\r\n');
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

/** The same five steps the owner sees in the app (hooks/useSetupSteps.ts). */
export function setup(u: Usage): { label: string; missing: string; done: boolean; detail: string }[] {
  const n = (k: number, one: string, many: string) => k === 1 ? `1 ${one}` : `${k} ${many}`;
  return [
    { label: 'Job site', missing: 'no job site yet', done: u.sites > 0, detail: n(u.sites, 'job site', 'job sites') },
    { label: 'Plan', missing: 'no plan yet', done: u.plans > 0, detail: n(u.plans, 'plan', 'plans') },
    { label: 'Crew', missing: 'no crew yet', done: u.crew > 0, detail: n(u.crew, 'worker', 'workers') },
    { label: 'Hours', missing: 'no hours yet', done: u.shifts > 0, detail: u.week_hours > 0 ? `${Math.round(u.week_hours)} hours by ${n(u.week_people, 'worker', 'workers')} in the last 7 days` : 'None in the last 7 days' },
    { label: 'Address and phone', missing: 'no address and phone yet', done: u.details, detail: 'Added' },
  ];
}

/** On trial, opened the app at least a day ago and has not done half of the steps: they need a hand. Says where they stopped. */
export function stuck(c: Client): string | null {
  if (c.status !== 'trial' || c.locked || !c.trial_started_at || Date.now() - new Date(c.trial_started_at).getTime() < 86_400_000) return null;
  const steps = setup(c.usage);
  const done = steps.filter((s) => s.done).length;
  return done >= 3 ? null : `Set up ${done} of 5, ${steps.find((s) => !s.done)!.missing}`;
}

/** The AI of this month eats more than half of what their plan brings in. */
export const costly = (c: Client) => c.ai.month > c.price / 2;
export const cents = (n: number) => n > 0 && n < 0.01 ? 'Under $0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
