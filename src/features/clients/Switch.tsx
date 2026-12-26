import { cn } from '@/lib/utils';

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(); }}
      className="-m-2 inline-flex shrink-0 items-center gap-2 p-2 disabled:opacity-50"
    >
      <span className={cn('relative h-7 w-12 rounded-full transition-colors', on ? 'bg-emerald-600' : 'bg-navy-300')}>
        <span className={cn('absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform', on && 'translate-x-5')} />
      </span>
      <span className="w-6 text-left text-sm font-medium text-ink">{on ? 'On' : 'Off'}</span>
    </button>
  );
}
