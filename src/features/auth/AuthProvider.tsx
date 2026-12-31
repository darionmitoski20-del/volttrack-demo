import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import type { Company, CompanyMember, Profile, Role } from '@/lib/database.types';
import { loadAccess, saveLink, type ClientAccess } from '@/features/clients/api';
import { savedFrom } from '@/lib/from';
import { BadEmail } from './demoEmail';

interface Membership {
  member: CompanyMember;
  company: Company;
}

interface AuthState {
  session: Session | null;
  profile: Profile | null;
  membership: Membership | null;
  role: Role | null;
  /** Trial / paid / turned off, for a client company. null for everybody else. */
  access: ClientAccess | null;
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  refresh: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  /** First step of the demo: saves the email. Throws BadEmail when the address cannot be right. */
  startDemo: (email: string) => Promise<void>;
  /** Second step: opens the demo. With the email when he comes from the sign-in page. */
  enterDemo: (role: DemoRole, email?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

/** Remembers which demo role this browser last picked, to rejoin silently. */
export const DEMO_ROLE_KEY = 'volttrack-demo-role';

/** The three doors of the demo. A manager is a worker with rights over his own crew, so his role in the company is 'employee'. */
export type DemoRole = Role | 'manager';
// eslint-disable-next-line react-refresh/only-export-components
export const homeOf = (r: DemoRole) => (r === 'owner' ? '/app' : r === 'manager' ? '/me/crew' : '/me');

/** The nameless session a demo visitor works with. */
async function demoSession(): Promise<Session> {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.is_anonymous) return data.session;
  if (data.session) await supabase.auth.signOut();
  const res = await supabase.auth.signInAnonymously();
  if (res.error) throw res.error;
  return res.data.session!;
}

async function sendEmail(email: string, role: DemoRole | null) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase.rpc as any)('demo_email', { p_email: email, p_role: role ?? 'none', p_from: savedFrom()?.from ?? null, p_ad: savedFrom()?.ad ?? null });
  // Only a wrong address stops him. If saving fails for another reason, he still sees the demo.
  if (error?.code === '22023') throw new BadEmail(error.message);
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadContext(userId: string): Promise<Pick<AuthState, 'profile' | 'membership' | 'access'>> {
  // First: it also switches the company on or off when its date has passed.
  const access = await loadAccess();
  const [{ data: profile }, { data: members }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('company_members')
      .select('*, companies(*)')
      .eq('user_id', userId)
      .eq('status', 'active')
      .order('created_at', { ascending: true })
      .limit(1),
  ]);

  const row = members?.[0] as (CompanyMember & { companies: Company }) | undefined;
  const membership: Membership | null = row
    ? { member: row, company: row.companies }
    : null;

  return { profile: profile ?? null, membership, access };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    session: null,
    profile: null,
    membership: null,
    role: null,
    access: null,
    loading: true,
  });

  // Only the latest applySession call may write state (avoids a stale load
  // overwriting a newer one, e.g. right after a demo join).
  const seq = useRef(0);
  const applySession = useCallback(async (session: Session | null) => {
    const mine = ++seq.current;
    if (!session) {
      setState({ session: null, profile: null, membership: null, role: null, access: null, loading: false });
      return;
    }
    const { profile, membership, access } = await loadContext(session.user.id);
    if (mine !== seq.current) return;
    setState({
      session,
      profile,
      membership,
      role: membership?.member.role ?? null,
      access,
      loading: false,
    });
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await applySession(data.session);
  }, [applySession]);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) void applySession(data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) void applySession(session);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await applySession(data.session);
  }, [applySession]);

  const startDemo = useCallback(async (email: string) => {
    await demoSession();
    await sendEmail(email, null);
  }, []);

  // Joins the demo company with the chosen role.
  const enterDemo = useCallback(async (role: DemoRole, email?: string) => {
    const session = await demoSession();
    if (email) await sendEmail(email, role);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase.rpc as any)('demo_join', { p_role: role });
    if (error) throw error;
    saveLink(null);
    try { localStorage.setItem(DEMO_ROLE_KEY, role); } catch { /* storage off: fine */ }
    await applySession(session);
  }, [applySession]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setState({ session: null, profile: null, membership: null, role: null, access: null, loading: false });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, refresh, signIn, startDemo, enterDemo, signOut }),
    [state, refresh, signIn, startDemo, enterDemo, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within <AuthProvider>');
  return ctx;
}
