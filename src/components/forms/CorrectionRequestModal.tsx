import { useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import { formatDateTime, localInputToUtcIso, nowLocalInputValue } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import { useActiveShift } from '@/hooks/useClock';
import { useRequestCorrection } from '@/hooks/useCorrections';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Select } from '@/components/ui/form';

/** Employee: "I forgot to clock in / out". Goes to the owner, who approves or rejects. */
export function CorrectionRequestModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { timezone } = useCompanyContext();
  const sites = useMyAssignedSites();
  const active = useActiveShift();
  const send = useRequestCorrection();
  const hasOpen = !!active.data;

  const today = nowLocalInputValue(timezone).slice(0, 10);
  const [kind, setKind] = useState<'in' | 'out'>('in');
  const [siteId, setSiteId] = useState('');
  const [date, setDate] = useState(today);
  const [start, setStart] = useState('07:00');
  const [end, setEnd] = useState('15:00');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const close = () => { setSent(false); setErr(null); setNote(''); setDate(today); onClose(); };
  const k = kind === 'out' && !hasOpen ? 'in' : kind;
  const siteValue = siteId || sites.data?.[0]?.id || '';

  // Finished earlier than started = the shift ran past midnight.
  const nextDay = (d: string) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
  const toMin = (t: string) => { const [h = '0', m = '0'] = t.split(':'); return Number(h) * 60 + Number(m); };
  const total = start && end ? ((toMin(end) - toMin(start) + 1440) % 1440) : 0;
  const endDate = start && end && toMin(end) <= toMin(start) ? nextDay(date) : date;

  const submit = async () => {
    setErr(null);
    if (!date || !end || (k === 'in' && (!siteValue || !start))) { setErr('Please fill in all the fields.'); return; }
    if (!note.trim()) { setErr('Write the reason for the correction.'); return; }
    const outIso = localInputToUtcIso(`${k === 'in' ? endDate : date}T${end}`, timezone);
    if (Date.parse(outIso) > Date.now()) { setErr('The finish time cannot be in the future.'); return; }
    if (k === 'out' && active.data && Date.parse(outIso) <= Date.parse(active.data.clock_in)) { setErr('The finish time must be after your shift started.'); return; }
    try {
      await send.mutateAsync({
        kind: k,
        jobSiteId: k === 'in' ? siteValue : null,
        inIso: k === 'in' ? localInputToUtcIso(`${date}T${start}`, timezone) : null,
        outIso,
        note: note.trim(),
      });
      setSent(true);
    } catch (e) {
      setErr(errorMessage(e, 'Could not send the request.'));
    }
  };

  return (
    <Modal open={open} onClose={close} title="Request a correction" className="max-w-sm">
      {sent ? (
        <div className="space-y-4">
          <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Sent. Your manager will approve it or reject it, and you will get a notification.</p>
          <Button variant="primary" fullWidth onClick={close}>Done</Button>
        </div>
      ) : (
        <div className="space-y-4">
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          {hasOpen && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-navy-50 p-1" role="radiogroup" aria-label="What to fix">
              {([['in', 'Missing shift'], ['out', 'Close open shift']] as const).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={k === id} onClick={() => setKind(id)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold ${k === id ? 'bg-white text-ink shadow-card' : 'text-ink-muted'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {k === 'in' ? (
            <>
              <FormField label="Job site" htmlFor="corr-site" required>
                <Select id="corr-site" value={siteValue} onChange={(e) => setSiteId(e.target.value)}>
                  {(sites.data ?? []).length === 0 && <option value="">No job sites</option>}
                  {(sites.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </FormField>
              <FormField label="Date" htmlFor="corr-date" required>
                <Input id="corr-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
              </FormField>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Started" htmlFor="corr-in" required>
                  <Input id="corr-in" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
                </FormField>
                <FormField label="Finished" htmlFor="corr-out" required>
                  <Input id="corr-out" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
                </FormField>
              </div>
              <p className="rounded-xl bg-navy-50 px-3 py-2.5 text-sm text-ink-muted">
                <b className="text-ink">{Math.floor(total / 60)}h {String(total % 60).padStart(2, '0')}m</b> total{endDate !== date ? ' · ends the next day' : ''}
              </p>
            </>
          ) : (
            <>
              <p className="rounded-xl bg-navy-50 px-3 py-2.5 text-sm text-ink">
                Open shift: <b>{active.data?.job_site?.name}</b>
                <span className="block text-xs text-ink-muted">Started {active.data ? formatDateTime(active.data.clock_in, timezone) : ''}</span>
              </p>
              <div className="grid grid-cols-2 gap-3">
                <FormField label="Date" htmlFor="corr-date2" required>
                  <Input id="corr-date2" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
                </FormField>
                <FormField label="Finished" htmlFor="corr-out2" required>
                  <Input id="corr-out2" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
                </FormField>
              </div>
            </>
          )}
          <FormField label="Reason for correction" htmlFor="corr-note" required>
            <Input id="corr-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Explain what needs changing" />
          </FormField>
          <Button variant="primary" fullWidth onClick={submit} loading={send.isPending}>Request review</Button>
        </div>
      )}
    </Modal>
  );
}
