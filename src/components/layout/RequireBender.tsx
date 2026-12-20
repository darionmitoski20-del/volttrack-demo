import { Outlet } from 'react-router-dom';
import { Ruler } from 'lucide-react';
import { useBenderEnabled } from '@/hooks/useCompany';
import { EmptyState } from '@/components/ui/states';

/** The Pipe Bender page shows only while the owner has it turned on in Settings. */
export function RequireBender() {
  const enabled = useBenderEnabled();
  if (enabled) return <Outlet />;
  return (
    <div className="mx-auto max-w-md pt-10">
      <EmptyState
        icon={Ruler}
        title="Pipe Bender is turned off"
        description="Ask your boss to turn Pipe Bender back on in Settings."
      />
    </div>
  );
}
