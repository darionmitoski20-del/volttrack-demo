import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { ago, canWrite, emailsCsv, stageText, waiting, type DemoEmail } from './admin';
import { day } from './api';

const FIRST = 5;
const TONE = { demo: 'neutral', trial: 'info', paid: 'success' } as const;
const side = (e: DemoEmail) => (e.role === 'none' ? 'Did not open it' : `Opened as ${e.role}`);
const times = (n: number) => (n === 1 ? '1 visit' : `${n} visits`);

type Act = (key: string, name: string, args: Record<string, unknown>, done: string) => Promise<boolean>;
const tel = (phone: string) => `tel:+1${phone.replace(/\D/g, '')}`;

/** Visitors of the demo who left a number. On top of the panel, until the administrator has called them. */
export function DemoCalls({ list, act, busy }: { list: DemoEmail[]; busy: string | null; act: Act }) {
  const calls = waiting(list);
  if (!calls.length) return null;
  return (
    <section aria-label="Asked for a call">
      <h2 className="mb-2 text-base font-semibold text-ink">Asked for a call</h2>
      <Card className="divide-y divide-navy-100">
        {calls.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
            <div className="min-w-0">
              <p className="font-medium tabular-nums text-ink">{e.phone}</p>
              <p className="break-all text-sm text-ink-muted">{e.email}</p>
              <p className="text-sm text-ink-muted">From the live demo, {ago(e.phone_at).toLowerCase()}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" loading={busy === `call-${e.id}`} icon={<Check className="h-4 w-4" aria-hidden />} onClick={() => void act(`call-${e.id}`, 'admin_demo_email_called', { p_id: e.id, p_done: true }, 'Marked as called')}>Called</Button>
              <a href={tel(e.phone!)} className="inline-flex h-11 items-center rounded-xl bg-volt-500 px-4 text-sm font-semibold text-navy-900 hover:bg-volt-400">Call</a>
            </div>
          </div>
        ))}
      </Card>
    </section>
  );
}

/** Everybody who opened the public demo. The administrator writes to the ones who have not bought. */
export function DemoEmails({ list, act, busy }: { list: DemoEmail[]; busy: string | null; act: Act }) {
  const { showToast } = useToast();
  const [only, setOnly] = useState(false);
  const [all, setAll] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DemoEmail | null>(null);
  const write = list.filter(canWrite);
  const rows = only ? write : list;
  const shown = all ? rows : rows.slice(0, FIRST);
  const opened = list.find((e) => e.id === openId) ?? null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(write.map((e) => e.email).join(', '));
      showToast(write.length === 1 ? '1 email copied' : `${write.length} emails copied`, 'Paste them in Bcc, so nobody sees the others.');
    } catch { showToast('Not copied', 'Your browser did not allow it. Use Download.'); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob(['\ufeff', emailsCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'demo-emails.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section aria-label="Demo emails">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Demo emails</h2>
          <p className="text-sm text-ink-muted">Everybody who gave an email for the live demo.</p>
        </div>
        {list.length > 0 && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant="secondary" className="flex-1 sm:flex-none" onClick={download} icon={<Download className="h-4 w-4" aria-hidden />}>Download</Button>
            <Button variant="primary" className="flex-1 sm:flex-none" disabled={!write.length} onClick={() => void copy()} icon={<Copy className="h-4 w-4" aria-hidden />}>Copy emails</Button>
          </div>
        )}
      </div>
      {list.length === 0 ? (
        <Card className="px-5 py-10 text-center text-sm text-ink-muted">Nobody yet. The next person who enters an email for the demo shows up here.</Card>
      ) : (
        <>
          <div className="mb-3 flex gap-2" role="group" aria-label="Show emails">
            {([[false, 'All', list.length], [true, 'Have not bought', write.length]] as const).map(([v, label, n]) => (
              <button key={label} type="button" aria-pressed={only === v} onClick={() => setOnly(v)}
                className={cn('h-10 shrink-0 rounded-xl px-3.5 text-sm', only === v ? 'bg-navy-900 font-medium text-white' : 'border border-navy-100 bg-white text-ink hover:bg-navy-100')}>
                {label} <span className={cn('tabular-nums', only === v ? 'text-navy-200' : 'text-ink-muted')}>{n}</span>
              </button>
            ))}
          </div>
          <Card className="overflow-hidden">
            {shown.length === 0 && <p className="px-5 py-10 text-center text-sm text-ink-muted">Everybody here has bought or unsubscribed.</p>}
            <ul className="divide-y divide-navy-100">
              {shown.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => setOpenId(e.id)} className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-navy-50">
                    <span className="min-w-0">
                      <span className="block break-all font-medium text-ink">{e.email}</span>
                      {e.phone && <span className="block text-sm tabular-nums text-ink">{e.phone}{e.called ? ', called' : ''}</span>}
                      <span className="block text-sm text-ink-muted">{side(e)}, {times(e.visits)}, {ago(e.last_at).toLowerCase()}</span>
                    </span>
                    <span className="flex gap-2">
                      {e.opted_out && <Badge tone="warning">Unsubscribed</Badge>}
                      <Badge tone={TONE[e.stage]}>{stageText(e)}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
          {rows.length > FIRST && <button type="button" onClick={() => setAll((v) => !v)} className="rounded-xl py-3 text-sm font-medium text-ink underline underline-offset-4">{all ? 'Show less' : `Show all ${rows.length}`}</button>}
        </>
      )}

      {opened && !removing && (
        <Modal open onClose={() => setOpenId(null)} title={opened.email}>
          <dl className="divide-y divide-navy-100 text-sm">
            {([['Stage', stageText(opened)], ['Opened as', opened.role === 'owner' ? 'Owner' : opened.role === 'employee' ? 'Employee' : 'Did not open it'], ['Visits', String(opened.visits)], ['First visit', day(opened.first_at)], ['Last visit', ago(opened.last_at)], ...(opened.phone ? [['Phone', `${opened.phone}${opened.called ? ', called' : ''}`]] as const : [])] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink-muted">{k}</dt><dd className="text-right text-ink">{v}</dd></div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-ink-muted">{opened.opted_out ? 'They asked not to get emails. They are left out of Copy emails.' : 'If they reply that they do not want your emails, mark them as unsubscribed.'}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            {!opened.opted_out && <a href={`mailto:${opened.email}`} className="inline-flex h-11 items-center rounded-xl bg-volt-500 px-4 text-sm font-semibold text-navy-900 hover:bg-volt-400">Write an email</a>}
            {opened.phone && <a href={tel(opened.phone)} className="inline-flex h-11 items-center rounded-xl border border-navy-100 px-4 text-sm text-ink hover:bg-navy-50">Call</a>}
            <Button variant="secondary" loading={busy === opened.id} onClick={() => void act(opened.id, 'admin_demo_email_opt_out', { p_id: opened.id, p_out: !opened.opted_out }, opened.opted_out ? 'They can get emails again' : 'Marked as unsubscribed')}>{opened.opted_out ? 'Can get emails again' : 'Mark as unsubscribed'}</Button>
            <Button variant="ghost" onClick={() => setRemoving(opened)}>Delete</Button>
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={!!removing}
        title={`Delete ${removing?.email}?`}
        message="It goes off this list for good. If they open the demo again, it comes back."
        confirmLabel="Delete"
        tone="danger"
        loading={!!removing && busy === `del-${removing.id}`}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => { const e = removing!; if (await act(`del-${e.id}`, 'admin_demo_email_delete', { p_id: e.id }, 'Email deleted')) { setRemoving(null); setOpenId(null); } }}
      />
    </section>
  );
}
