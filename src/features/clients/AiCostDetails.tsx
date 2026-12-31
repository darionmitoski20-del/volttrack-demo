import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { adminRpc, cents, costly, KIND, mainReason, monthName, usesWhen, type AiDetails, type Client } from './admin';
import { usd } from './api';

const FIRST = 6;

/** One line with a bar behind the number, so the biggest cost is seen at once. */
function Line({ label, sub, value, max }: { label: string; sub?: string; value: number; max: number }) {
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words text-ink">{label}{sub && <span className="text-ink-muted">, {sub}</span>}</span><span className="shrink-0 tabular-nums text-ink">{cents(value)}</span></div>
      <div className="mt-1.5 h-1.5 rounded-full bg-navy-100" aria-hidden><div className="h-full rounded-full bg-navy-700" style={{ width: `${max > 0 ? Math.max((value / max) * 100, value > 0 ? 2 : 0) : 0}%` }} /></div>
    </li>
  );
}

/** Where the AI money of one company goes: on what, by whom, month by month and use by use. */
export function AiCostDetails({ account }: { account: string }) {
  const [d, setD] = useState<AiDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let on = true;
    adminRpc<AiDetails>('admin_ai', { p_account: account }).then((x) => on && setD(x)).catch((e) => on && setError(errorMessage(e)));
    return () => { on = false; };
  }, [account]);
  if (error) return <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>;
  if (!d) return <p className="mt-3 text-sm text-ink-muted">Loading what it was spent on…</p>;
  if (!d.uses.length) return <p className="mt-3 text-sm text-ink-muted">They have not used the AI yet.</p>;

  const reason = mainReason(d);
  const top = (list: { usd: number }[]) => Math.max(0, ...list.map((x) => Number(x.usd)));
  const months = d.months.slice(Math.max(0, d.months.findIndex((m) => Number(m.usd) > 0))).reverse();
  const uses = all ? d.uses : d.uses.slice(0, FIRST);
  return (
    <div className="mt-4 space-y-5">
      {reason && <p className="rounded-xl bg-navy-50 px-4 py-3 text-sm text-ink">{reason}</p>}
      {d.kinds.length > 0 && (
        <div className="grid gap-5 sm:grid-cols-2">
          <div><h4 className="text-sm font-medium text-ink">On what, this month</h4><ul>{d.kinds.map((k) => { const t = KIND[k.kind]; return <Line key={k.kind} label={t?.label ?? k.kind} sub={`${k.n} ${t ? (k.n === 1 ? t.one : t.many) : 'uses'}`} value={Number(k.usd)} max={top(d.kinds)} />; })}</ul></div>
          <div><h4 className="text-sm font-medium text-ink">By whom, this month</h4><ul>{d.people.map((p, i) => <Line key={i} label={p.name === 'Unknown' ? 'Not recorded' : p.name} sub={p.n === 1 ? '1 time' : `${p.n} times`} value={Number(p.usd)} max={top(d.people)} />)}</ul></div>
        </div>
      )}
      <div>
        <h4 className="text-sm font-medium text-ink">Month by month</h4>
        <ul className="grid gap-x-5 sm:grid-cols-2">{months.map((m) => <Line key={m.month} label={monthName(m.month)} value={Number(m.usd)} max={top(d.months)} />)}</ul>
      </div>
      <div>
        <h4 className="text-sm font-medium text-ink">Each use, the newest first</h4>
        <ul className="divide-y divide-navy-100">
          {uses.map((u, i) => (
            <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
              <div className="min-w-0"><p className="break-words text-ink">{u.what}</p><p className="text-ink-muted">{[u.name === 'Unknown' ? null : u.name, usesWhen(u.at)].filter(Boolean).join(', ')}</p></div>
              <span className="shrink-0 tabular-nums text-ink">{cents(Number(u.usd))}</span>
            </li>
          ))}
        </ul>
        {d.uses.length > FIRST && <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 py-2 text-sm font-medium text-ink underline underline-offset-4">{all ? 'Show less' : `Show ${d.uses.length - FIRST} more`}</button>}
        <p className="mt-1 text-sm text-ink-muted">What somebody asked is private and is not kept here.</p>
      </div>
    </div>
  );
}

/** From the number on top of the panel: which company the money goes to. */
export function AiByCompany({ clients, open, onClose }: { clients: Client[]; open: (id: string) => void; onClose: () => void }) {
  const rows = clients.filter((c) => c.ai.month > 0).sort((a, b) => b.ai.month - a.ai.month);
  const total = rows.reduce((n, c) => n + c.ai.month, 0);
  return (
    <Modal open onClose={onClose} title={`AI cost this month: ${cents(total)}`}>
      {rows.length === 0 ? <p className="text-sm text-ink-muted">No company has used the AI this month.</p> : (
        <ul className="-my-3 divide-y divide-navy-100">
          {rows.map((c) => {
            const parts = ([['plans', c.ai.plans], ['questions', c.ai.questions], ['ask_volt', c.ai.ask_volt], ['scans', c.ai.scans]] as [string, number][]).sort((a, b) => b[1] - a[1]);
            const label = KIND[parts[0]![0]]!.label;
            return (
              <li key={c.id}>
                <button type="button" onClick={() => open(c.id)} className="flex w-full items-start justify-between gap-3 py-3 text-left">
                  <span className="min-w-0"><span className="block break-words font-medium text-ink underline-offset-4 hover:underline">{c.company}</span><span className="block text-sm text-ink-muted">Mostly {label === 'Ask Volt' ? label : label.toLowerCase()}. {c.status === 'paid' ? `They pay ${usd(c.price)} a month.` : 'They do not pay yet.'}</span></span>
                  <span className="shrink-0 text-right"><span className={cn('block tabular-nums', costly(c) ? 'font-medium text-red-700' : 'text-ink')}>{cents(c.ai.month)}</span>{costly(c) && <Badge tone="danger">Too much</Badge>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
