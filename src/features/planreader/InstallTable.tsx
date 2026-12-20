import { useState } from 'react';
import { FileDown } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/supabase';
import { useCompany, useSetMountStandard } from '@/hooks/useCompany';
import type { AiInstall } from './ai';

/** Key of a device type in the company standards: lower case, letters and digits only. */
export function standardKey(device?: string) {
  return (device ?? '').replace(/^~\s*/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const SUGGEST = ['18" AFF', '44" AFF', '48" AFF', '84" AFF', 'Ceiling'];

interface Row extends AiInstall { key: string; height: string | null; from: 'plan' | 'company' | 'missing' }

/** What to install: every device type from the legend with count, mounting height and spec. */
export function InstallTable({ items, notes, isOwner, projectName }: { items: AiInstall[]; notes: string[]; isOwner: boolean; projectName: string }) {
  const { showToast } = useToast();
  const company = useCompany();
  const setStd = useSetMountStandard();
  const standards = (company.data?.mount_standards ?? {}) as Record<string, string>;
  const [edit, setEdit] = useState<Row | null>(null);
  const [value, setValue] = useState('');

  const rows: Row[] = items.map((it) => {
    const key = standardKey(it.device);
    const fromPlan = (it.mount_height ?? '').trim();
    if (fromPlan && !/^null$|not (stated|specified|shown)/i.test(fromPlan)) return { ...it, key, height: fromPlan, from: 'plan' };
    if (standards[key]) return { ...it, key, height: standards[key], from: 'company' };
    return { ...it, key, height: null, from: 'missing' };
  });
  const missing = rows.filter((r) => r.from === 'missing').length;

  const open = (r: Row) => {
    if (!isOwner) return;
    setEdit(r);
    setValue(r.from === 'company' ? r.height ?? '' : '');
  };

  const save = async () => {
    if (!edit) return;
    try {
      await setStd.mutateAsync({ current: standards, key: edit.key, height: value });
      setEdit(null);
    } catch (e) {
      showToast('Could not save', errorMessage(e, 'Try again.'));
    }
  };

  const pdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'landscape' });
    doc.setFont('helvetica', 'bold').setFontSize(15).text(`${projectName || 'Plan'} – What to install`, 40, 44);
    doc.setFont('helvetica', 'normal').setFontSize(9).text('Read by AI from the legend and notes. Check the drawings before work.', 40, 60);
    autoTable(doc, {
      startY: 74,
      head: [['Symbol', 'Device', 'Count', 'Mount height', 'Spec / note', 'Source']],
      body: rows.map((r) => [
        r.symbol ?? '', (r.device ?? '').replace(/^~\s*/, ''), r.count ?? '',
        r.height ? r.height + (r.from === 'company' ? ' (company standard)' : '') : 'NOT SPECIFIED',
        r.spec ?? '', r.from === 'company' ? 'Company standard' : r.source ?? '',
      ]),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [13, 21, 38] },
      columnStyles: { 0: { cellWidth: 46, fontStyle: 'bold' }, 2: { cellWidth: 40, halign: 'right' } },
    });
    if (notes.length) {
      const y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 80) + 20;
      autoTable(doc, { startY: y, head: [['General notes used']], body: notes.map((n) => [n]), styles: { fontSize: 8 }, headStyles: { fillColor: [80, 90, 105] } });
    }
    doc.save(`${(projectName || 'plan').replace(/[^\w-]+/g, '-')}-install.pdf`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">
          {rows.length} device types{missing > 0 && <> · <b className="text-amber-700">{missing} without a height</b></>}
        </p>
        <Button size="sm" variant="secondary" icon={<FileDown className="h-4 w-4" />} onClick={pdf}>PDF</Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-navy-100">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="bg-navy-50 text-left text-xs uppercase tracking-wide text-ink-muted">
              <th className="px-3 py-2">Sym</th>
              <th className="px-3 py-2">Device</th>
              <th className="px-3 py-2 text-right">Count</th>
              <th className="px-3 py-2">Mount height</th>
              <th className="px-3 py-2">Spec / note</th>
              <th className="px-3 py-2">Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={`border-t border-navy-100 align-top ${r.from === 'missing' ? 'bg-amber-50/60' : ''}`}>
                <td className="px-3 py-2"><span className="inline-block min-w-[36px] rounded border border-navy-300 px-1.5 py-0.5 text-center font-mono text-xs font-bold">{r.symbol || '—'}</span></td>
                <td className="px-3 py-2 font-medium text-ink">{(r.device ?? '').replace(/^~\s*/, '')}{r.device?.startsWith('~') && <span className="ml-1 text-amber-600">~</span>}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.count ?? '—'}</td>
                <td className="px-3 py-2">
                  {r.from === 'plan' && <span className="font-medium">{r.height}</span>}
                  {r.from !== 'plan' && (
                    <button
                      type="button"
                      disabled={!isOwner}
                      onClick={() => open(r)}
                      className={r.from === 'missing'
                        ? 'rounded-lg border border-dashed border-amber-500 bg-amber-50 px-2 py-1 text-left text-xs font-semibold text-amber-800 disabled:cursor-default'
                        : 'text-left font-medium text-ink underline decoration-dotted disabled:no-underline'}
                    >
                      {r.from === 'missing' ? (isOwner ? 'Not specified · set' : 'Not specified') : r.height}
                    </button>
                  )}
                </td>
                <td className="px-3 py-2 text-xs text-ink-muted">{r.spec}</td>
                <td className={`px-3 py-2 text-xs ${r.from === 'company' ? 'font-semibold text-emerald-700' : r.from === 'missing' ? 'font-semibold text-amber-700' : 'text-ink-muted'}`}>
                  {r.from === 'company' ? 'Company standard' : r.from === 'missing' ? 'Not in plans' : r.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-subtle">
        Heights come only from the legend, notes and schedules. {isOwner ? 'Tap a yellow height to set your company standard — it is used on every plan.' : 'The owner sets heights the plans do not give.'}
      </p>

      {notes.length > 0 && (
        <details className="rounded-xl bg-navy-50/60 px-4 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-ink">General notes the AI used ({notes.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 font-mono text-xs text-ink-muted">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Height for ${(edit?.device ?? '').replace(/^~\s*/, '')}`}>
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">The plans do not say. This becomes your company standard for this device on every plan.</p>
          <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder='e.g. 18" AFF' />
          <div className="flex flex-wrap gap-1.5">
            {SUGGEST.map((s) => (
              <button key={s} type="button" onClick={() => setValue(s)} className="rounded-full bg-navy-50 px-3 py-1.5 text-sm hover:bg-navy-100">{s}</button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            {edit?.from === 'company' && <Button variant="ghost" onClick={() => { setValue(''); }}>Clear</Button>}
            <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
            <Button variant="primary" loading={setStd.isPending} onClick={save}>Save</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
