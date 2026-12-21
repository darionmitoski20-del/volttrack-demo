import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, MapPin, User, ChevronRight } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { useJobSites } from '@/hooks/useJobSites';
import { useEmployees } from '@/hooks/useEmployees';
import { Modal } from '@/components/ui/Modal';
import { navFor } from './nav';

interface Hit { key: string; label: string; sub: string; to: string; icon: typeof Search }

/** Search box in the header. Click it or press Ctrl+K (Cmd+K) to open the search window. */
export function HeaderSearch() {
  const navigate = useNavigate();
  const { role } = useAuth();
  const isOwner = role === 'owner';
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const sites = useJobSites();
  const crew = useEmployees();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 30);
    else { setQ(''); setSel(0); }
  }, [open]);

  const hits = useMemo<Hit[]>(() => {
    const s = q.trim().toLowerCase();
    const pages = navFor(role ?? 'employee', { bidsEnabled, benderEnabled })
      .filter((i) => !s || i.label.toLowerCase().includes(s))
      .map((i) => ({ key: `p${i.to}`, label: i.label, sub: i.group === 'bottom' ? 'General' : i.group ?? 'Page', to: i.to, icon: i.icon }));
    if (!s) return pages;
    const js = (sites.data ?? [])
      .filter((x) => `${x.name} ${x.client_name ?? ''} ${x.address ?? ''}`.toLowerCase().includes(s))
      .map((x) => ({ key: `s${x.id}`, label: x.name, sub: x.address || x.client_name || 'Job site', to: isOwner ? `/app/job-sites/${x.id}` : '/me/job-sites', icon: MapPin }));
    const people = (crew.data ?? [])
      .filter((m) => (m.profile?.full_name ?? '').toLowerCase().includes(s))
      .map((m) => ({ key: `e${m.user_id}`, label: m.profile?.full_name ?? 'Teammate', sub: m.role === 'owner' ? 'Owner' : 'Crew', to: isOwner ? `/app/employees/${m.user_id}` : `/me/chat`, icon: User }));
    return [...pages, ...js, ...people].slice(0, 12);
  }, [q, role, isOwner, bidsEnabled, benderEnabled, sites.data, crew.data]);

  const go = (h: Hit) => {
    setOpen(false);
    navigate(h.to);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-9 w-64 items-center gap-2 rounded-lg border border-navy-100 bg-navy-50/60 pl-3 pr-2 text-sm text-ink-subtle hover:border-navy-200 md:flex"
      >
        <Search className="h-4 w-4" />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded border border-navy-100 bg-white px-1.5 py-0.5 text-[10px] font-medium">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <button type="button" onClick={() => setOpen(true)} aria-label="Search" className="grid h-9 w-9 place-items-center rounded-lg text-ink-muted hover:bg-navy-50 md:hidden">
        <Search className="h-5 w-5" />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="Search" className="max-w-md">
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((v) => Math.min(v + 1, hits.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((v) => Math.max(v - 1, 0)); }
            if (e.key === 'Enter' && hits[sel]) go(hits[sel]);
          }}
          placeholder="Find a page, job site or teammate"
          aria-label="Find a page, job site or teammate"
          className="h-11 w-full rounded-xl border-2 border-blue-400 px-3.5 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-4 focus:ring-blue-100"
        />
        {hits.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-muted">Nothing found for “{q.trim()}”.</p>
        ) : (
          <ul role="listbox" className="-mx-1 mt-3">
            {hits.map((h, i) => (
              <li key={h.key} role="option" aria-selected={i === sel} className="border-b border-navy-50 last:border-0">
                <button
                  type="button"
                  onMouseEnter={() => setSel(i)}
                  onClick={() => go(h)}
                  className={`flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-left ${i === sel ? 'bg-navy-50/70' : ''}`}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600"><h.icon className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{h.label}</span>
                    <span className="block truncate text-xs text-ink-subtle">{h.sub}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-subtle" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
