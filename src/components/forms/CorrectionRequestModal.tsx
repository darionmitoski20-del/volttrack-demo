import { useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import { formatDateTime, localInputToUtcIso, nowLocalInputValue } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import { useActiveShift } from '@/hooks/useClock';
import { useRequestCorrection } from '@/hooks/useCorrections';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Select, Textarea } from '@/components/ui/form';

/** Employee: "I forgot to clock in / out". Goes to the owner, who approves or rejects. */
export function CorrectionRequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { timezone } = useCompanyContext();
  const sites = useMyAssignedSites();
  const active = useActiveShift();
  const send = useRequestCorrection();
  const hasOpen = !!active.data;

  const [kind, setKind] = useState<'in' | 'out'>('in');
  const [siteId, setSiteId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const close = () => { setSent(false); setErr(null); setStart(''); setEnd(''); setNote(''); onClose(); };
  const k = kind === 'out' && !hasOpen ? 'in' : kind;
  const max = nowLocalInputValue(timezone);

  const submit = async () => {
    setErr(null);
    if (!end || (k === 'in' && (!siteId || !start))) { setErr('Please fill in all the fields.'); return; }
    try {
      await send.mutateAsync({
        kind: k,
        jobSiteId: k === 'in' ? siteId : null,
        inIso: k === 'in' ? localInputToUtcIso(start, timezone) : null,
        outIso: localInputToUtcIso(end, timezone),
        note: note.trim(),
      });
      setSent(true);
    } catch (e) {
      setErr(errorMessage(e, 'Could not send the request.'));
    }
  };

  return (
    <Modal open={open} onClose={close} title="Forgot to clock in or out?">
      {sent ? (
        <div className="space-y-4">
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Sent. Your manager will approve it or reject it, and you will get a notification.</p>
          <div className="flex justify-end"><Button variant="primary" onClick={close}>Done</Button></div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-ink-muted">Tell your manager the real times. Your hours are fixed only after they approve.</p>
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {([['in', 'I forgot to clock in'], ['out', 'I forgot to clock out']] as const).map(([id, label]) => (
              <button
                key={id} type="button" role="radio" aria-checked={k === id}
                disabled={id === 'out' && !hasOpen}
                onClick={() => setKind(id)}
                className={`rounded-xl border px-3 py-2.5 text-sm font-semibold disabled:opacity-40 ${k === id ? 'border-volt-500 bg-volt-50 text-ink' : 'border-navy-100 text-ink-muted'}`}
              >
                {label}
              </button>
            ))}
          </div>
          {!hasOpen && <p className="text-xs text-ink-subtle">“Forgot to clock out” is available only while you have an open shift.</p>}
          {k === 'in' ? (
            <>
              <FormField label="Job site" htmlFor="corr-site" required>
                <Select id="corr-site" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                  <option value="">Select a job site…</option>
                  {(sites.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </FormField>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label="I started at" htmlFor="corr-in" required>
                  <Input id="corr-in" type="datetime-local" max={max} value={start} onChange={(e) => setStart(e.target.value)} />
                </FormField>
                <FormField label="I finished at" htmlFor="corr-out" required>
                  <Input id="corr-out" type="datetime-local" max={max} value={end} onChange={(e) => setEnd(e.target.value)} />
                </FormField>
              </div>
            </>
          ) : (
            <>
              <p className="rounded-xl bg-navy-50 px-3 py-2 text-sm text-ink">
                Your open shift: <b>{active.data?.job_site?.name}</b>, started {active.data ? formatDateTime(active.data.clock_in, timezone) : ''}
              </p>
              <FormField label="I really finished at" htmlFor="corr-out2" required>
                <Input id="corr-out2" type="datetime-local" max={max} value={end} onChange={(e) => setEnd(e.target.value)} />
              </FormField>
            </>
          )}
          <FormField label="Note" htmlFor="corr-note" hint="Optional.">
            <Textarea id="corr-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. My phone died" />
          </FormField>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={send.isPending}>Send to manager</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
