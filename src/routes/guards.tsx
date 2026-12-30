import { useEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { DEMO_ROLE_KEY, homeOf, useAuth, type DemoRole } from '@/features/auth/AuthProvider';
import type { Role } from '@/lib/database.types';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { LockedScreen } from '@/features/clients/LockedScreen';
import { savedLink } from '@/features/clients/api';
import { savedEmail } from '@/features/auth/demoEmail';

/** Requires an authenticated session. */
export function ProtectedRoute() {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <FullPageSpinner />;
  if (!session) return <Navigate to="/signin" replace state={{ from: location }} />;
  return <Outlet />;
}

/**
 * Requires an active company membership. Authenticated users with no company
 * are sent to create one (owner onboarding entry point).
 */
export function RequireCompany() {
  const { membership, loading, session, access } = useAuth();
  if (loading) return <FullPageSpinner />;
  if (access?.locked) return <LockedScreen access={access} />;
  if (!membership && (session?.user.is_anonymous || savedLink())) return <DemoRejoin />;
  if (!membership) return <Navigate to="/create-company" replace />;
  return <Outlet />;
}

/**
 * A demo visitor whose demo seat was folded into a newer one (another tab or
 * device tapped the same role). Never show "Set up your company" in the demo:
 * rejoin with the last role, or go back to the sign-in page to pick one.
 */
export function DemoRejoin() {
  const { enterDemo, signOut } = useAuth();
  const navigate = useNavigate();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const link = savedLink();
    if (link) { navigate(`/c/${link}`, { replace: true }); return; }  // a client company's phone
    let role: DemoRole | null = null;
    try {
      const v = localStorage.getItem(DEMO_ROLE_KEY);
      if (v === 'owner' || v === 'manager' || v === 'employee') role = v;
    } catch { /* storage off */ }
    const back = async () => { await signOut(); navigate('/signin', { replace: true }); };
    if (!role || !savedEmail()) { void back(); return; }  // the email comes first
    enterDemo(role)
      .then(() => navigate(homeOf(role), { replace: true }))
      .catch(() => void back());
  }, [enterDemo, signOut, navigate]);
  return <FullPageSpinner />;
}

/** Restricts a subtree to a single role, redirecting others to their home. */
export function RoleRoute({ role }: { role: Role }) {
  const { role: current, loading } = useAuth();
  if (loading) return <FullPageSpinner />;
  if (current !== role) {
    return <Navigate to={current === 'owner' ? '/app' : '/me'} replace />;
  }
  return <Outlet />;
}
