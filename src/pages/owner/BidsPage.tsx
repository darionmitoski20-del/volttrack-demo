import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Clock, FileStack, Plus, Send, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { BID_STATUSES, bidStatus, useBids, type BidRow } from '@/hooks/useBids';
import type { BidStatus } from '@/lib/database.types';
import { PageHeader, StatCard } from '@/components/ui/widgets';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { EmptyState, SkeletonRows } from '@/components/ui/states';
import { BidFormModal } from '@/components/forms/BidFormModal';

const DAY = 24 * 3600 * 1000;

export function daysLeft(due: string | null): number | null {
  if (!due) return null;
  return Math.ceil((new Date(due).getTime() - Date.now()) / DAY);
}

export function DueChip({ bid }: { bid: BidRow }) {
  const { timezone } = useCompanyContext();
  if (!bid.due_at) return <span className="text-ink-subtle">—</span>;
  const d = daysLeft(bid.due_at)!;
  const open = bid.status === 'invited' || bid.status === 'estimating';
  const when = formatDateTime(bid.due_at, timezone);
  if (!open) return <span className="text-ink-muted">{when}</span>;
  const urgent = d <= 3;
  const label = d < 0 ? 'past due' : d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`;
  return (
    <span className={cn('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', urgent ? 'bg-red-100 text-red-800' : 'bg-navy-100 text-navy-700')}>
      {when} · {label}
    </span>
  );
}

export function BidStatusBadge({ status }: { status: BidStatus }) {
  const s = bidStatus(status);
  return <span className={cn('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', s.cls)}>{s.id === 'won' ? 'Won → Job site' : s.label}</span>;
}

const money = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));

/** Bids the company is working on. Owner only. */
export function BidsPage() {
  const bids = useBids();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | BidStatus>('all');
  const [adding, setAdding] = useState(false);
  const list = bids.data ?? [];

  const stats = useMemo(() => {
    const open = list.filter((b) => b.status === 'invited' || b.status === 'estimating');
    const year = new Date().getFullYear();
    const decided = list.filter((b) => (b.status === 'won' || b.status === 'lost') && b.decided_at && new Date(b.decided_at).getFullYear() === year);
    return {
      open: open.length,
      soon: open.filter((b) => { const d = daysLeft(b.due_at); return d != null && d <= 3; }).length,
      submitted: list.filter((b) => b.status === 'submitted').length,
      won: decided.filter((b) => b.status === 'won').length,
      decided: decided.length,
    };
  }, [list]);

  const shown = filter === 'all' ? list : list.filter((b) => b.status === filter);
  const count = (s: BidStatus) => list.filter((b) => b.status === s).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bids"
        subtitle="Projects you are bidding on. Only you can see this page."
        actions={<Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>New bid</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open bids" value={stats.open} icon={FileStack} />
        <StatCard label="Due in 3 days" value={stats.soon} icon={Clock} tone={stats.soon ? 'danger' : 'neutral'} />
        <StatCard label="Submitted, waiting" value={stats.submitted} icon={Send} tone="volt" />
        <StatCard label="Won this year" value={<>{stats.won} <span className="text-sm font-medium text-ink-muted">of {stats.decided}</span></>} icon={Trophy} tone="success" />
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Filter bids">
        {(['all', ...BID_STATUSES.map((s) => s.id)] as ('all' | BidStatus)[]).map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={filter === s}
            onClick={() => setFilter(s)}
            className={cn(
              'shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition',
              filter === s ? 'bg-navy-900 text-white' : 'border border-navy-200 bg-white text-ink hover:bg-navy-50',
            )}
          >
            {s === 'all' ? `All · ${list.length}` : `${bidStatus(s).label} · ${count(s)}`}
          </button>
        ))}
      </div>

      <Card className="overflow-hidden">
        {bids.isLoading ? (
          <div className="p-5"><SkeletonRows rows={4} /></div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon={FileStack}
            title={list.length ? 'No bids here' : 'No bids yet'}
            description="Add the projects you are bidding on. Upload the plans and Plan Reader counts them."
            action={!list.length && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>New bid</Button>}
          />
        ) : (
          <>
            {/* phone: cards */}
            <ul className="divide-y divide-navy-100 md:hidden">
              {shown.map((b) => (
                <li key={b.id}>
                  <Link to={`/app/bids/${b.job_site_id}`} className="block space-y-2 p-4 active:bg-navy-50">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-ink">{b.site.name}</p>
                        <p className="truncate text-xs text-ink-muted">{b.gc_name ?? 'No GC'}</p>
                      </div>
                      <BidStatusBadge status={b.status} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <DueChip bid={b} />
                      <span className="font-semibold">{money(b.amount)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {/* desktop: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-subtle">
                    <th className="px-5 py-3 font-semibold">Project</th>
                    <th className="px-3 py-3 font-semibold">GC / Client</th>
                    <th className="px-3 py-3 font-semibold">Bid due</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="px-3 py-3 text-right font-semibold">Bid amount</th>
                    <th className="px-5 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-100">
                  {shown.map((b) => (
                    <tr key={b.id} className="cursor-pointer hover:bg-navy-50/60" onClick={() => navigate(`/app/bids/${b.job_site_id}`)}>
                      <td className="px-5 py-3.5">
                        <Link to={`/app/bids/${b.job_site_id}`} className="font-semibold text-ink hover:underline" onClick={(e) => e.stopPropagation()}>{b.site.name}</Link>
                        {b.scope && <p className="text-xs text-ink-muted">{b.scope}</p>}
                      </td>
                      <td className="px-3 py-3.5 text-ink-muted">{b.gc_name ?? '—'}</td>
                      <td className="px-3 py-3.5"><DueChip bid={b} /></td>
                      <td className="px-3 py-3.5"><BidStatusBadge status={b.status} /></td>
                      <td className="px-3 py-3.5 text-right font-semibold">{money(b.amount)}</td>
                      <td className="px-5 py-3.5 text-right">
                        {b.status === 'won' ? (
                          <Link to={`/app/job-sites/${b.job_site_id}`} onClick={(e) => e.stopPropagation()} className="rounded-lg border border-navy-200 px-3 py-1.5 text-xs font-semibold hover:bg-navy-50">Job site</Link>
                        ) : (
                          <span className="rounded-lg border border-navy-200 px-3 py-1.5 text-xs font-semibold">Open</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <BidFormModal open={adding} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/app/bids/${id}`)} />
    </div>
  );
}
