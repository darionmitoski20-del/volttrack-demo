import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, FileUp, Map as MapIcon, Pencil, Trash2, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { formatDate, formatDateTime } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useCurrentPlan } from '@/hooks/usePlans';
import { useBid, useDeleteBid, useSetBidStatus, useWinBid, type BidRow } from '@/hooks/useBids';
import type { BidStatus } from '@/lib/database.types';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { FormField, Input } from '@/components/ui/form';
import { EmptyState, SkeletonRows } from '@/components/ui/states';
import { BidFormModal } from '@/components/forms/BidFormModal';
import { BidStatusBadge, daysLeft } from './BidsPage';

const STEPS: { id: BidStatus; label: string }[] = [
  { id: 'invited', label: 'Invited' },
  { id: 'estimating', label: 'Estimating' },
  { id: 'submitted', label: 'Submitted' },
];

const money = (n: number | null) => (n == null ? 'Not set' : n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }));

/** One bid: deadline, status, plans with Plan Reader counts, and Won → job site. Route id = its job site id. */
export function BidDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { timezone } = useCompanyContext();
  const bid = useBid(id);
  const setStatus = useSetBidStatus();
  const del = useDeleteBid();
  const [editing, setEditing] = useState(false);
  const [winning, setWinning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (bid.isLoading) return <Card><CardBody><SkeletonRows rows={5} /></CardBody></Card>;
  const b = bid.data;
  if (!b) {
    return (
      <Card>
        <EmptyState title="Bid not found" action={<Link to="/app/bids" className="text-sm font-semibold underline">Back to bids</Link>} />
      </Card>
    );
  }

  const d = daysLeft(b.due_at);
  const open = b.status === 'invited' || b.status === 'estimating';
  const move = (status: BidStatus) => {
    setError(null);
    setStatus.mutate({ bid: b, status }, { onError: (e) => setError(errorMessage(e, 'Could not change status.')) });
  };

  return (
    <div className="space-y-5">
      <Link to="/app/bids" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Bids
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-ink sm:text-2xl">{b.site.name}</h1>
            <BidStatusBadge status={b.status} />
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            {[b.gc_name && `GC: ${b.gc_name}`, b.gc_contact, b.site.address].filter(Boolean).join(' · ') || 'Add the GC and address with Edit.'}
          </p>
          {b.scope && <p className="mt-0.5 text-sm text-ink-muted">Scope: {b.scope}</p>}
        </div>
        {b.due_at && (
          <div className={cn('shrink-0 rounded-2xl border px-4 py-3 sm:text-right', open && d != null && d <= 3 ? 'border-red-300 bg-red-50 text-red-800' : 'border-navy-100 bg-white text-ink')}>
            <p className="text-xs font-bold uppercase tracking-wide">Bid due</p>
            <p className="text-lg font-bold">{formatDateTime(b.due_at, timezone)}</p>
            {open && d != null && <p className="text-sm font-medium">{d < 0 ? 'Past due' : d === 0 ? 'Due today' : `${d} day${d === 1 ? '' : 's'} left`}</p>}
          </div>
        )}
      </div>

      {b.status !== 'won' && b.status !== 'lost' && (
        <ol aria-label="Bid status" className="grid grid-cols-3 gap-2">
          {STEPS.map((s, i) => {
            const at = STEPS.findIndex((x) => x.id === b.status);
            const done = i < at;
            const cur = i === at;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => !cur && move(s.id)}
                  disabled={setStatus.isPending}
                  aria-current={cur ? 'step' : undefined}
                  className={cn(
                    'w-full rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition',
                    cur ? 'bg-volt-500 text-navy-900' : done ? 'bg-navy-900 text-white' : 'border border-navy-200 bg-white text-ink-muted hover:bg-navy-50',
                  )}
                >
                  {i + 1} · {s.label} {done && '✓'}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <PlansCard bid={b} />

        <div className="space-y-5">
          <Card>
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Bid info</h2>
                <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>Edit</Button>
              </div>
              <Row label="Walk-through" value={b.walkthrough_at ? formatDateTime(b.walkthrough_at, timezone) : '—'} />
              <Row label="Bid amount" value={money(b.amount)} strong />
              <Row label="Added" value={`${formatDate(b.created_at, timezone)}${b.source === 'email' ? ' · from email' : ''}`} />
              {b.submitted_at && <Row label="Submitted" value={formatDate(b.submitted_at, timezone)} />}
              {b.decided_at && <Row label={b.status === 'won' ? 'Won' : 'Decided'} value={formatDate(b.decided_at, timezone)} />}
              {b.notes && <p className="whitespace-pre-line rounded-xl bg-navy-50 px-3 py-2 text-sm text-ink">{b.notes}</p>}
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-2.5">
              <h2 className="text-base font-semibold">Result</h2>
              {b.status === 'won' ? (
                <>
                  <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Won. This is now a job site with all its plans.</p>
                  <Button variant="success" fullWidth onClick={() => navigate(`/app/job-sites/${b.job_site_id}`)}>Open job site</Button>
                  <Button variant="ghost" fullWidth size="sm" loading={setStatus.isPending} onClick={() => move('submitted')}>Undo (back to Submitted)</Button>
                </>
              ) : b.status === 'lost' ? (
                <>
                  <p className="rounded-xl bg-navy-50 px-3 py-2 text-sm text-ink-muted">Lost. Kept here for your records.</p>
                  <Button variant="secondary" fullWidth loading={setStatus.isPending} onClick={() => move('submitted')}>Undo (back to Submitted)</Button>
                </>
              ) : (
                <>
                  {b.status !== 'submitted' && (
                    <Button variant="secondary" fullWidth icon={<Check className="h-4 w-4" />} loading={setStatus.isPending} onClick={() => move('submitted')}>Mark as submitted</Button>
                  )}
                  <Button variant="success" fullWidth size="lg" icon={<Trophy className="h-4 w-4" />} onClick={() => setWinning(true)}>Won → Create job site</Button>
                  <Button variant="secondary" fullWidth onClick={() => move('lost')} loading={setStatus.isPending}>Lost</Button>
                  <p className="rounded-xl bg-emerald-50 px-3 py-2 text-xs leading-relaxed text-emerald-800">
                    When won, the job site gets the same name, address and plans with all Plan Reader counts. Then you assign the crew.
                  </p>
                </>
              )}
              {b.status !== 'won' && (
                <Button variant="ghost" size="sm" fullWidth icon={<Trash2 className="h-4 w-4" />} className="text-red-600" onClick={() => setDeleting(true)}>Delete bid</Button>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      <BidFormModal open={editing} bid={b} onClose={() => setEditing(false)} />
      <WinModal open={winning} bid={b} onClose={() => setWinning(false)} onDone={() => navigate(`/app/job-sites/${b.job_site_id}`)} />
      <ConfirmDialog
        open={deleting}
        title="Delete bid?"
        message="The bid and its plans are deleted. This can't be undone."
        confirmLabel="Delete"
        loading={del.isPending}
        onCancel={() => setDeleting(false)}
        onConfirm={() => del.mutate(b, { onSuccess: () => navigate('/app/bids'), onError: (e) => { setDeleting(false); setError(errorMessage(e, 'Could not delete.')); } })}
      />
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className={cn('text-right', strong ? 'font-semibold' : 'font-medium')}>{value}</span>
    </div>
  );
}

/** Plan Reader counts of the bid's plans (the newest version). */
function PlansCard({ bid }: { bid: BidRow }) {
  const plan = useCurrentPlan(bid.job_site_id);
  const planUrl = bid.status === 'won' ? `/app/job-sites/${bid.job_site_id}/plans` : `/app/bids/${bid.job_site_id}/plans`;

  const sum = useMemo(() => {
    const items = (plan.data?.items ?? []).filter((i) => !i.existing);
    const unknown = items.filter((i) => i.cls === 'UNKNOWN').length;
    const by = new Map<string, number>();
    for (const i of items) if (i.cls !== 'UNKNOWN') by.set(i.name, (by.get(i.name) ?? 0) + 1);
    const top = [...by.entries()].sort((a, b) => b[1] - a[1]);
    const floors = new Map<string, number>();
    const sheetFloor = new Map((plan.data?.sheets ?? []).map((s) => [s.number, s.floor || 'Other']));
    for (const i of items) if (i.cls !== 'UNKNOWN') {
      const f = sheetFloor.get(i.sheet) ?? 'Other';
      floors.set(f, (floors.get(f) ?? 0) + 1);
    }
    return { total: items.length - unknown, unknown, top, floors: [...floors.entries()] };
  }, [plan.data]);

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Plans · Plan Reader</h2>
          <Link to={planUrl} className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800">
            {plan.data ? <MapIcon className="h-4 w-4" /> : <FileUp className="h-4 w-4" />}
            {plan.data ? 'Open Plan Reader' : 'Upload plans'}
          </Link>
        </div>
        {plan.isLoading ? (
          <SkeletonRows rows={3} />
        ) : !plan.data ? (
          <p className="rounded-xl border border-dashed border-navy-200 px-4 py-6 text-center text-sm text-ink-muted">
            Upload the bid drawings (PDF). Plan Reader counts every device, floor by floor. New addenda go in as revisions.
          </p>
        ) : (
          <>
            <p className="text-sm text-ink-muted">
              Version {plan.data.version.n} · {plan.data.sheets.length} sheets · {sum.total} devices counted
              {sum.unknown > 0 && <span className="font-semibold text-amber-700"> · {sum.unknown} to review</span>}
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {sum.top.slice(0, 8).map(([name, n]) => (
                <div key={name} className="rounded-xl border border-navy-100 p-3">
                  <p className="text-2xl font-bold">{n}</p>
                  <p className="line-clamp-2 text-xs font-medium text-ink-muted">{name}</p>
                </div>
              ))}
            </div>
            {sum.floors.length > 1 && (
              <div className="divide-y divide-navy-100 rounded-xl border border-navy-100">
                {sum.floors.map(([f, n]) => (
                  <div key={f} className="flex justify-between px-3 py-2 text-sm"><span>{f}</span><span className="font-semibold">{n} devices</span></div>
                ))}
              </div>
            )}
            {sum.top.length > 8 && (
              <Link to={planUrl} className="inline-block text-sm font-semibold underline">See all {sum.top.length} kinds in Plan Reader</Link>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}

function WinModal({ open, bid, onClose, onDone }: { open: boolean; bid: BidRow; onClose: () => void; onDone: () => void }) {
  const win = useWinBid();
  const [start, setStart] = useState('');
  const [hours, setHours] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const h = hours.trim() ? Number(hours) : null;
    if (h != null && (Number.isNaN(h) || h < 0)) return setError('Hours must be a number.');
    win.mutate(
      { bid, start_date: start || null, estimated_hours: h },
      { onSuccess: () => { onClose(); onDone(); }, onError: (er) => setError(errorMessage(er, 'Could not create the job site.')) },
    );
  };

  return (
    <Modal open={open} onClose={onClose} title="Bid won – create job site" className="max-w-lg">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-subtle">Moves to the job site</p>
          <ul className="space-y-1.5 text-sm">
            {['Name, address and GC', 'Plans with all Plan Reader counts, revisions and AI report', `Bid amount as job budget (${money(bid.amount)})`].map((t) => (
              <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t}</li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Start date" htmlFor="w-start">
            <Input id="w-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </FormField>
          <FormField label="Estimated hours" htmlFor="w-hours">
            <Input id="w-hours" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
          </FormField>
        </div>
        <p className="text-xs text-ink-muted">After this you assign the crew on the job site page.</p>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="success" loading={win.isPending}>Create job site</Button>
        </div>
      </form>
    </Modal>
  );
}
