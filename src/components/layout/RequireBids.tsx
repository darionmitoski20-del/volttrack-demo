import { Navigate, Outlet } from 'react-router-dom';
import { useBidsAccess } from '@/hooks/useCompany';
import { SkeletonRows } from '@/components/ui/states';

/** Bids pages open only on the Business plan. Everybody else (an old link, a bookmark) goes to the dashboard. */
export function RequireBids() {
  const { enabled, loading } = useBidsAccess();
  if (enabled) return <Outlet />;
  return loading ? <SkeletonRows /> : <Navigate to="/app" replace />;
}
