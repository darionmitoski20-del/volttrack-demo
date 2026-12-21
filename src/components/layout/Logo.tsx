import { Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Logo({ className, compact = false, dark = false }: { className?: string; compact?: boolean; dark?: boolean }) {
  return (
    <span className={cn('flex items-center gap-2 font-semibold', className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-volt-500">
        <Zap className="h-5 w-5 text-navy-900" fill="currentColor" strokeWidth={1.5} />
      </span>
      {!compact && (
        <span className={cn('text-lg tracking-tight', dark ? 'text-navy-900' : 'text-white')}>
          Volt<span className={dark ? 'text-volt-600' : 'text-volt-400'}>Tracking</span>
        </span>
      )}
    </span>
  );
}
