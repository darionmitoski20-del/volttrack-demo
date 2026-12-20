import { Link, Outlet } from 'react-router-dom';
import { FileStack } from 'lucide-react';
import { useBidsEnabled } from '@/hooks/useCompany';
import { EmptyState } from '@/components/ui/states';

/** Bids pages show only while the owner has Bids turned on in Settings. */
export function RequireBids() {
  const enabled = useBidsEnabled();
  if (enabled) return <Outlet />;
  return (
    <div className="mx-auto max-w-md pt-10">
      <EmptyState
        icon={FileStack}
        title="Bids is turned off"
        description="Your bids are saved. Turn Bids back on in Settings to see them again."
        action={
          <Link to="/app/settings" className="inline-flex h-10 items-center rounded-xl bg-volt-500 px-4 text-sm font-bold text-navy-900 hover:bg-volt-400">
            Open Settings
          </Link>
        }
      />
    </div>
  );
}
