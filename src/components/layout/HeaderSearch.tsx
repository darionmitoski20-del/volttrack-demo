import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, MapPin, User, CornerDownLeft } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled } from '@/hooks/useCompany';
import { useJobSites } from '@/hooks/useJobSites';
import { useEmployees } from '@/hooks/useEmployees';
import { navFor } from './nav';

interface Hit { key: string; label: string; sub: string; to: string; icon: typeof Search }

/** Owner search box: pages, job sites and crew. Ctrl+K (or Cmd+K) jumps into it. */
export function HeaderSearch() {
  const navigate = useNavigate();
  const { role } = useAuth();
  const bidsEnabled = useBidsEnabled();
  const sites = useJobSites();
  const crew = useEmployees();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hits = useMemo<Hit[]>(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const pages = navFor(role ?? 'owner', { bidsEnabled })
      .filter((i) => i.label.toLowerCase().includes(s))
      .map((i) => ({ key: `p${i.to}`, label: i.label, sub: 'Page', to: i.to, icon: i.icon }));
    const js = (sites.data ?? [])
      .filter((x) => `${x.name} ${x.client_name ?? ''} ${x.address ?? ''}`.toLowerCase().includes(s))
      .map((x) => ({ key: `s${x.id}`, label: x.name, sub: x.client_name || x.address || 'Job site', to: `/app/job-sites/${x.id}`, icon: MapPin }));
    const people = (crew.data ?? [])
      .filter((m) => (m.profile?.full_name ?? '').toLowerCase().includes(s))
      .map((m) => ({ key: `e${m.user_id}`, label: m.profile?.full_name ?? 'Crew', sub: m.role === 'owner' ? 'Owner' : 'Crew', to: `/app/employees/${m.user_id}`, icon: User }));
    return [...pages, ...js, ...people].slice(0, 8);
  }, [q, role, bidsEnabled, sites.data, crew.data]);

  const go = (h: Hit) => {
    navigate(h.to);
    setQ('');
    setOpen(false);
    ref.current?.blur();
  };

  return (
    <div className="relative hidden w-72 md:block">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(v + 1, hits.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(v - 1, 0)); }
          if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
          if (e.key === 'Escape') { setQ(''); ref.current?.blur(); }
        }}
        placeholder="Search…"
        aria-label="Search pages, job sites and crew"
        className="h-9 w-full rounded-lg border border-navy-100 bg-navy-50/60 pl-9 pr-14 text-sm text-ink placeholder:text-ink-subtle focus:border-navy-300 focus:bg-white focus:outline-none"
      />
      <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-navy-100 bg-white px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle">
        {isMac ? '⌘K' : 'Ctrl K'}
      </kbd>
      {open && q.trim() && (
        <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border border-navy-100 bg-white shadow-pop">
          {hits.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-muted">Nothing found for “{q.trim()}”.</p>
          ) : (
            <ul role="listbox">
              {hits.map((h, i) => (
                <li key={h.key} role="option" aria-selected={i === sel}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setSel(i)}
                    onClick={() => go(h)}
                    className={`flex w-full items-center gap-3 px-3 py-2.5 text-left ${i === sel ? 'bg-navy-50' : ''}`}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-navy-50 text-navy-600"><h.icon className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{h.label}</span>
                      <span className="block truncate text-xs text-ink-subtle">{h.sub}</span>
                    </span>
                    {i === sel && <CornerDownLeft className="h-3.5 w-3.5 text-ink-subtle" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
