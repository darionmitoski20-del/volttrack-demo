import { useAuth } from '@/features/auth/AuthProvider';

/** Managers are part of Pro and Business. The public demo shows the Pro plan. The database checks it too. */
export function useManagersAllowed() {
  const { access } = useAuth();
  return !access || access.demo || access.plan !== 'starter';
}
