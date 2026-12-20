import { useState } from 'react';
import { Camera, Receipt, Sparkles, Trash2, AlertTriangle } from 'lucide-react';
import { errorMessage, supabase } from '@/lib/supabase';
import { compressImage } from '@/lib/imageCompression';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useJobSiteOptions } from '@/hooks/useJobSites';
import { receiptAlreadySaved, useAddMaterialsBulk, useMaterialCategories, useParseReceipt, type ReceiptRead } from '@/hooks/useMaterials';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { FormField, Input, Select } from '@/components/ui/form';

const AI_CATEGORIES = ['Wire & cable', 'Conduit', 'Fittings', 'Boxes', 'Devices', 'Lighting', 'Breakers & panels', 'Fasteners & supports', 'Tools', 'Other'];
const UNITS = ['pcs', 'ft', 'box', 'roll', 'pack', 'set'];

interface Row { keep: boolean; name: string; category: string; quantity: string; unit: string; price: string }

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const money = (n?: number | null) => (typeof n === 'number' ? `$${n.toFixed(2)}` : '—');

/** Photo of a store receipt → AI reads the lines → check → save them all as materials of one job site. */
export function ScanReceiptModal({ open, onClose, jobSiteId = '' }: { open: boolean; onClose: () => void; jobSiteId?: string }) {
  const { companyId } = useCompanyContext();
  const jobSites = useJobSiteOptions();
  const categories = useMaterialCategories();
  const parse = useParseReceipt();
  const save = useAddMaterialsBulk();
  const [site, setSite] = useState(jobSiteId);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [read, setRead] = useState<ReceiptRead | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [dupes, setDupes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const catOptions = [...new Set([...AI_CATEGORIES, ...(categories.data ?? []).map((c) => c.name)])];

  const reset = () => {
    setSite(jobSiteId); setFile(null); setPreview(null); setReceiptUrl(null); setRead(null);
    setRows([]); setDupes(0); setBusy(false); setError(null);
  };
  const close = () => { reset(); onClose(); };

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setRead(null); setRows([]);
    if (!f.type.startsWith('image/') && f.type !== 'application/pdf') { setError('Use a photo or a PDF of the receipt.'); return; }
    let use: File = f;
    if (f.type.startsWith('image/')) { try { use = await compressImage(f); } catch { use = f; } }
    setFile(use);
    setPreview(use.type.startsWith('image/') ? URL.createObjectURL(use) : null);
  };

  const scan = async () => {
    if (!site) { setError('Choose the job site first.'); return; }
    if (!file) { setError('Take a photo of the receipt.'); return; }
    setBusy(true); setError(null);
    try {
      // keep the receipt with the materials
      const ext = file.type === 'application/pdf' ? 'pdf' : 'jpg';
      const path = `materials/${site}/${Date.now()}-receipt.${ext}`;
      const up = await supabase.storage.from('material-photos').upload(path, file, { contentType: file.type });
      if (up.error) setError(`The receipt photo could not be stored (${up.error.message}). The items can still be saved.`);
      else setReceiptUrl(supabase.storage.from('material-photos').getPublicUrl(path).data.publicUrl);
      const r = await parse.mutateAsync({ data: await toBase64(file), mime: file.type || 'image/jpeg' });
      setRead(r);
      if (up.error === null) setError(null);
      setRows(r.items.filter((i) => (i.name ?? '').trim()).map((i) => ({
        keep: true,
        name: String(i.name).trim(),
        category: i.category && catOptions.includes(i.category) ? i.category : 'Other',
        quantity: String(i.quantity && i.quantity > 0 ? i.quantity : 1),
        unit: i.unit && UNITS.includes(i.unit) ? i.unit : 'pcs',
        price: typeof i.unit_price === 'number' && i.unit_price > 0 ? i.unit_price.toFixed(2)
          : typeof i.line_total === 'number' && i.line_total > 0 ? (i.line_total / (i.quantity || 1)).toFixed(2) : '',
      })));
      setDupes(r.receipt_no ? await receiptAlreadySaved(companyId, r.receipt_no) : 0);
      if (!r.items.length) setError('AI found no items on this receipt. Try a sharper photo, flat and in good light.');
    } catch (e) {
      setError(errorMessage(e, 'AI could not read the receipt.'));
    } finally {
      setBusy(false);
    }
  };

  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const kept = rows.filter((r) => r.keep && r.name.trim() && Number(r.quantity) > 0);
  const sum = kept.reduce((a, r) => a + (Number(r.price) || 0) * Number(r.quantity), 0);

  const saveAll = async () => {
    if (!kept.length) { setError('Nothing to save.'); return; }
    setError(null);
    const note = ['Receipt', read?.store, read?.date, read?.receipt_no ? `#${read.receipt_no}` : null].filter(Boolean).join(' · ');
    try {
      await save.mutateAsync({
        jobSiteId: site, receiptUrl, note,
        rows: kept.map((r) => ({ name: r.name.trim(), categoryName: r.category, quantity: Number(r.quantity), unit: r.unit, price: r.price ? Number(r.price) : null })),
      });
      close();
    } catch (e) {
      setError(errorMessage(e, 'Could not save the materials.'));
    }
  };

  return (
    <Modal open={open} onClose={close} title="Scan receipt" className="max-w-3xl">
      <div className="space-y-4">
        <FormField label="Job site">
          <Select value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="">Choose the job site…</option>
            {(jobSites.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </FormField>

        {!read && (
          <>
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-navy-200 bg-navy-50/50 px-4 py-6 text-center hover:border-navy-400">
              {preview ? (
                <img src={preview} alt="Receipt" className="max-h-64 rounded-lg object-contain" />
              ) : file ? (
                <span className="flex items-center gap-2 text-sm font-medium text-ink"><Receipt className="h-5 w-5" /> {file.name}</span>
              ) : (
                <>
                  <Camera className="h-8 w-8 text-ink-muted" />
                  <span className="font-semibold text-ink">Take a photo of the receipt</span>
                  <span className="text-xs text-ink-muted">Flat, whole receipt, good light. PDF works too.</span>
                </>
              )}
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            </label>
            <Button variant="primary" fullWidth icon={<Sparkles className="h-4 w-4" />} loading={busy} disabled={!file || !site} onClick={scan}>
              {busy ? 'AI is reading the receipt…' : 'Read with AI'}
            </Button>
          </>
        )}

        {read && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-navy-50/70 px-4 py-3 text-sm">
              <span className="font-semibold text-ink">{read.store || 'Store'}{read.date ? ` · ${read.date}` : ''}{read.receipt_no ? ` · #${read.receipt_no}` : ''}</span>
              <span className="text-ink-muted">Tax {money(read.tax)} · Total <b className="text-ink">{money(read.total)}</b></span>
            </div>
            {dupes > 0 && (
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                This receipt (#{read.receipt_no}) looks already saved ({dupes} items). Save again only if it is a different purchase.
              </p>
            )}
            <p className="text-sm text-ink-muted">Check each line. Fix anything the AI read wrong, untick what is not for this job.</p>
            <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
              {rows.map((r, i) => (
                <div key={i} className={`rounded-xl border p-3 ${r.keep ? 'border-navy-100 bg-white' : 'border-navy-100 bg-navy-50/60 opacity-60'}`}>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="h-5 w-5 shrink-0" checked={r.keep} onChange={(e) => setRow(i, { keep: e.target.checked })} aria-label="Save this line" />
                    <Input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} aria-label="Item" />
                    <button type="button" aria-label="Remove line" className="rounded-lg p-2 text-ink-muted hover:bg-red-50 hover:text-red-600" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 pl-7 sm:grid-cols-4">
                    <Select value={r.category} onChange={(e) => setRow(i, { category: e.target.value })} aria-label="Category">
                      {catOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                    </Select>
                    <Input type="number" inputMode="decimal" min="0" step="any" value={r.quantity} onChange={(e) => setRow(i, { quantity: e.target.value })} aria-label="Quantity" />
                    <Select value={r.unit} onChange={(e) => setRow(i, { unit: e.target.value })} aria-label="Unit">
                      {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                    </Select>
                    <Input type="number" inputMode="decimal" min="0" step="0.01" placeholder="$ each" value={r.price} onChange={(e) => setRow(i, { price: e.target.value })} aria-label="Price each" />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-ink-muted">{kept.length} items · <b className="text-ink">${sum.toFixed(2)}</b> before tax</span>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => { setRead(null); setRows([]); }}>Scan again</Button>
                <Button variant="primary" loading={save.isPending} onClick={saveAll}>Save {kept.length} to job site</Button>
              </div>
            </div>
          </>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <p className="text-xs text-ink-subtle">AI reads the receipt. Always check it before saving. The receipt photo is kept with the items.</p>
      </div>
    </Modal>
  );
}
