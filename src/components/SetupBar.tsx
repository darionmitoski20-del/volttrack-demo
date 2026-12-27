import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useSetupSteps } from '@/hooks/useSetupSteps';

const KEY = 'vt-setup-open';

/** One thin bar on every page (not the dashboard, which has the full card) until the company is set up. */
export function SetupBar() {
  const steps = useSetupSteps();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } });
  if (!steps || pathname === '/app') return null;

  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done)!;
  const here = pathname === next.to.split('?')[0];
  const toggle = () => { setOpen(!open); try { localStorage.setItem(KEY, open ? '0' : '1'); } catch { /* storage off: fine */ } };

  return (
    <section aria-label="Company setup" className="border-b border-navy-100 bg-white">
      <div className="h-1 bg-navy-100" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <div className="h-full bg-volt-500 transition-[width] duration-500" style={{ width: `${Math.max(4, (done / steps.length) * 100)}%` }} />
      </div>
      <div className="flex items-center gap-3 px-4 py-2 lg:px-6">
        <p className="min-w-0 flex-1 text-sm text-ink">
          <span className="mr-2 whitespace-nowrap text-ink-muted">Setup {done}/{steps.length}</span>
          <span className="font-semibold">{next.label}</span>
        </p>
        {!here && (
          <Link to={next.to} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-volt-500 px-3 text-sm font-semibold text-navy-900 hover:bg-volt-400 lg:h-9">
            {next.cta} <ArrowRight className="hidden h-4 w-4 sm:block" />
          </Link>
        )}
        <button type="button" onClick={toggle} aria-expanded={open} aria-label={open ? 'Hide setup steps' : 'Show setup steps'} className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-navy-50 lg:grid">
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {open && (
        <ol className="hidden flex-wrap gap-x-6 gap-y-1 px-6 pb-2.5 text-xs lg:flex">
          {steps.map((s, i) => (
            <li key={s.id}>
              <Link to={s.to} className={cn('inline-flex items-center gap-1.5 py-0.5 hover:underline', s.done ? 'text-ink-subtle' : s.id === next.id ? 'font-semibold text-ink' : 'text-ink-muted')}>
                {s.done ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Done" /> : <span>{i + 1}.</span>} {s.label}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
