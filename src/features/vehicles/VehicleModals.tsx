import { useEffect, useState } from 'react';
import { Camera, Sparkles, X } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { compressImage } from '@/lib/imageCompression';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Checkbox, FormField, Input, Select, Textarea } from '@/components/ui/form';
import { useEmployees } from '@/hooks/useEmployees';
import {
  uploadVehicleFile, useAddVehicleDoc, useAddVehicleExpense, useAddVehicleService, useReportVehicleIssue,
  useSaveVehicle, useVehicleScan, type VehicleInput,
} from '@/hooks/useVehicles';
import type { Vehicle, VehicleDocKind, VehicleExpenseKind } from '@/lib/database.types';

const today = () => new Date().toLocaleDateString('en-CA');
const num = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return Number.isFinite(n) && String(s).trim() !== '' ? n : null; };
const isoOrEmpty = (s?: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : '');

/** Photo (or PDF) picker with a small preview. */
function PhotoPick({ label, file, onFile, pdf = false }: { label: string; file: File | null; onFile: (f: File | null) => void; pdf?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setUrl(null); return; }
    const u = URL.createObjectURL(file); setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const pick = async (f?: File) => {
    if (!f) return;
    if (f.type.startsWith('image/')) { try { onFile(await compressImage(f)); } catch { onFile(f); } }
    else onFile(f);
  };
  return (
    <div className="flex-1">
      {file ? (
        <div className="relative flex h-24 items-center justify-center overflow-hidden rounded-xl border border-navy-100 bg-navy-50 text-xs text-ink-muted">
          {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : file.name}
          <button type="button" onClick={() => onFile(null)} aria-label="Remove" className="absolute right-1 top-1 rounded-lg bg-white/90 p-1"><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <label className="flex h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-navy-200 bg-navy-50/50 text-xs font-medium text-ink-muted hover:bg-navy-50">
          <Camera className="h-5 w-5" /> {label}
          <input type="file" accept={pdf ? 'image/*,application/pdf' : 'image/*'} capture={pdf ? undefined : 'environment'} className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      )}
    </div>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null;
}

function Actions({ onCancel, onSave, saving, label = 'Save', disabled }: { onCancel: () => void; onSave: () => void; saving: boolean; label?: string; disabled?: boolean }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
      <Button variant="primary" onClick={onSave} loading={saving} disabled={disabled}>{label}</Button>
    </div>
  );
}

// ---------------------------------------------------------------- add / edit van (owner)

export function VehicleFormModal({ open, onClose, vehicle }: { open: boolean; onClose: () => void; vehicle?: Vehicle | null }) {
  const employees = useEmployees();
  const save = useSaveVehicle();
  const blank = { name: '', make_model: '', year: '', plate: '', vin: '', driver_id: '', reg_expires: '', ins_expires: '', insp_expires: '', oil_interval_mi: '5000', oil_interval_months: '6' };
  const [f, setF] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setF(vehicle ? {
      name: vehicle.name, make_model: vehicle.make_model ?? '', year: vehicle.year ? String(vehicle.year) : '', plate: vehicle.plate ?? '', vin: vehicle.vin ?? '',
      driver_id: vehicle.driver_id ?? '', reg_expires: vehicle.reg_expires ?? '', ins_expires: vehicle.ins_expires ?? '', insp_expires: vehicle.insp_expires ?? '',
      oil_interval_mi: String(vehicle.oil_interval_mi), oil_interval_months: String(vehicle.oil_interval_months),
    } : blank);
  }, [open, vehicle]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const people = (employees.data ?? []).filter((m) => m.status === 'active' && m.profile);

  const submit = async () => {
    if (!f.name.trim()) { setError('Give the van a name, e.g. Van 1.'); return; }
    const input: Partial<VehicleInput> = {
      name: f.name.trim(), make_model: f.make_model.trim() || null, year: num(f.year), plate: f.plate.trim().toUpperCase() || null, vin: f.vin.trim().toUpperCase() || null,
      driver_id: f.driver_id || null, reg_expires: f.reg_expires || null, ins_expires: f.ins_expires || null, insp_expires: f.insp_expires || null,
      oil_interval_mi: num(f.oil_interval_mi) ?? 5000, oil_interval_months: num(f.oil_interval_months) ?? 6,
    };
    try { await save.mutateAsync({ id: vehicle?.id, input }); onClose(); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <Modal open={open} onClose={onClose} title={vehicle ? `Edit ${vehicle.name}` : 'Add a van'}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Name" required><Input value={f.name} onChange={set('name')} placeholder="Van 1" /></FormField>
          <FormField label="Plate"><Input value={f.plate} onChange={set('plate')} placeholder="X47-KPL" /></FormField>
          <FormField label="Make & model"><Input value={f.make_model} onChange={set('make_model')} placeholder="Ford Transit 250" /></FormField>
          <FormField label="Year"><Input value={f.year} onChange={set('year')} inputMode="numeric" placeholder="2021" /></FormField>
        </div>
        <FormField label="VIN"><Input value={f.vin} onChange={set('vin')} /></FormField>
        <FormField label="Driver">
          <Select value={f.driver_id} onChange={set('driver_id')}>
            <option value="">No driver</option>
            {people.map((m) => <option key={m.user_id} value={m.user_id}>{m.profile!.full_name}</option>)}
          </Select>
        </FormField>
        <div className="grid grid-cols-3 gap-3">
          <FormField label="Registration until"><Input type="date" value={f.reg_expires} onChange={set('reg_expires')} /></FormField>
          <FormField label="Insurance until"><Input type="date" value={f.ins_expires} onChange={set('ins_expires')} /></FormField>
          <FormField label="Inspection until"><Input type="date" value={f.insp_expires} onChange={set('insp_expires')} /></FormField>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Oil change every (miles)"><Input value={f.oil_interval_mi} onChange={set('oil_interval_mi')} inputMode="numeric" /></FormField>
          <FormField label="…or every (months)"><Input value={f.oil_interval_months} onChange={set('oil_interval_months')} inputMode="numeric" /></FormField>
        </div>
        <p className="text-xs text-ink-subtle">Tip: you can also fill the dates by scanning the registration and insurance card.</p>
        <ErrorLine error={error} />
        <Actions onCancel={onClose} onSave={() => void submit()} saving={save.isPending} label={vehicle ? 'Save' : 'Add van'} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- scan registration / insurance / inspection (owner)

const DOC_KINDS: { v: VehicleDocKind; l: string }[] = [
  { v: 'registration', l: 'Registration' }, { v: 'insurance', l: 'Insurance card' }, { v: 'inspection', l: 'Inspection' }, { v: 'other', l: 'Other' },
];

export function ScanDocModal({ open, onClose, vehicles, vehicleId }: { open: boolean; onClose: () => void; vehicles: Vehicle[]; vehicleId?: string }) {
  const scan = useVehicleScan();
  const add = useAddVehicleDoc();
  const [file, setFile] = useState<File | null>(null);
  const [vid, setVid] = useState('');
  const [kind, setKind] = useState<VehicleDocKind>('registration');
  const [expires, setExpires] = useState('');
  const [read, setRead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setFile(null); setVid(vehicleId ?? vehicles[0]?.id ?? ''); setKind('registration'); setExpires(''); setRead(false); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ai = async () => {
    if (!file) { setError('Take a photo of the document first.'); return; }
    setError(null);
    try {
      const r = await scan.mutateAsync({ kind: 'document', files: [file] });
      if (r.type && DOC_KINDS.some((d) => d.v === r.type)) setKind(r.type);
      setExpires(isoOrEmpty(r.expires));
      const plate = (r.plate ?? '').replace(/[\s-]/g, '').toUpperCase();
      const match = plate && vehicles.find((v) => (v.plate ?? '').replace(/[\s-]/g, '').toUpperCase() === plate);
      if (match) setVid(match.id);
      setRead(true);
    } catch (e) { setError(errorMessage(e)); }
  };
  const submit = async () => {
    if (!file || !vid) { setError('Choose the van and add the photo.'); return; }
    setBusy(true); setError(null);
    try {
      const path = await uploadVehicleFile(vid, 'docs', file, kind);
      await add.mutateAsync({ vehicleId: vid, kind, filePath: path, expires: expires || null });
      onClose();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="Scan registration / insurance">
      <div className="space-y-3">
        <div className="flex gap-2"><PhotoPick label="Photo or PDF" file={file} onFile={(f) => { setFile(f); setRead(false); }} pdf /></div>
        <Button fullWidth onClick={() => void ai()} loading={scan.isPending} disabled={!file} icon={<Sparkles className="h-4 w-4" />}>Read with AI</Button>
        {read && <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-800">AI filled the fields below. Check them before saving.</p>}
        <FormField label="Van">
          <Select value={vid} onChange={(e) => setVid(e.target.value)}>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}{v.plate ? ` · ${v.plate}` : ''}</option>)}
          </Select>
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Document">
            <Select value={kind} onChange={(e) => setKind(e.target.value as VehicleDocKind)}>{DOC_KINDS.map((d) => <option key={d.v} value={d.v}>{d.l}</option>)}</Select>
          </FormField>
          <FormField label="Expires"><Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} /></FormField>
        </div>
        <p className="text-xs text-ink-subtle">The photo is seen only by you. The date updates the van and the reminders.</p>
        <ErrorLine error={error} />
        <Actions onCancel={onClose} onSave={() => void submit()} saving={busy} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- add service (owner + driver)

export function AddServiceModal({ open, onClose, vehicle }: { open: boolean; onClose: () => void; vehicle: Vehicle | null }) {
  const scan = useVehicleScan();
  const add = useAddVehicleService();
  const blank = { date: today(), work: '', isOil: false, odometer: '', shop: '', cost: '' };
  const [f, setF] = useState(blank);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [odo, setOdo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setF(blank); setReceipt(null); setOdo(null); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ai = async () => {
    const files = [receipt, odo].filter(Boolean) as File[];
    if (!files.length) { setError('Add a photo of the receipt or the odometer.'); return; }
    setError(null);
    try {
      const r = await scan.mutateAsync({ kind: 'service', files });
      setF((p) => ({
        date: isoOrEmpty(r.date) || p.date, work: r.work ?? p.work, isOil: r.is_oil_change ?? p.isOil,
        odometer: r.odometer != null ? String(Math.round(r.odometer)) : p.odometer, shop: r.shop ?? p.shop, cost: r.cost != null ? String(r.cost) : p.cost,
      }));
    } catch (e) { setError(errorMessage(e)); }
  };
  const submit = async () => {
    if (!vehicle) return;
    if (!f.work.trim()) { setError('Write what was done, e.g. Oil change.'); return; }
    setBusy(true); setError(null);
    try {
      const receiptPath = receipt ? await uploadVehicleFile(vehicle.id, 'files', receipt, 'service') : null;
      const odometerPath = odo ? await uploadVehicleFile(vehicle.id, 'files', odo, 'odometer') : null;
      await add.mutateAsync({ vehicleId: vehicle.id, date: f.date || today(), work: f.work.trim(), isOil: f.isOil, odometer: num(f.odometer) != null ? Math.round(num(f.odometer)!) : null, shop: f.shop.trim(), cost: num(f.cost), receiptPath, odometerPath });
      onClose();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Add service${vehicle ? ` · ${vehicle.name}` : ''}`}>
      <div className="space-y-3">
        <div className="flex gap-2">
          <PhotoPick label="Shop receipt" file={receipt} onFile={setReceipt} pdf />
          <PhotoPick label="Odometer" file={odo} onFile={setOdo} />
        </div>
        <Button fullWidth onClick={() => void ai()} loading={scan.isPending} disabled={!receipt && !odo} icon={<Sparkles className="h-4 w-4" />}>Read with AI</Button>
        <FormField label="Work done" required><Input value={f.work} onChange={(e) => setF({ ...f, work: e.target.value })} placeholder="Oil change + filter" /></FormField>
        <Checkbox label="This was an oil change" checked={f.isOil} onChange={(e) => setF({ ...f, isOil: e.target.checked })} />
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></FormField>
          <FormField label="Odometer (miles)"><Input value={f.odometer} onChange={(e) => setF({ ...f, odometer: e.target.value })} inputMode="numeric" /></FormField>
          <FormField label="Shop"><Input value={f.shop} onChange={(e) => setF({ ...f, shop: e.target.value })} /></FormField>
          <FormField label="Cost ($)"><Input value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" /></FormField>
        </div>
        <ErrorLine error={error} />
        <Actions onCancel={onClose} onSave={() => void submit()} saving={busy} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- add cost: fuel (owner + driver), insurance / loan / other (owner)

const COST_KINDS: { v: VehicleExpenseKind; l: string }[] = [
  { v: 'fuel', l: 'Fuel' }, { v: 'insurance', l: 'Insurance' }, { v: 'loan', l: 'Loan / lease payment' }, { v: 'other', l: 'Other' },
];

export function AddCostModal({ open, onClose, vehicle, ownerKinds }: { open: boolean; onClose: () => void; vehicle: Vehicle | null; ownerKinds: boolean }) {
  const scan = useVehicleScan();
  const add = useAddVehicleExpense();
  const blank = { kind: 'fuel' as VehicleExpenseKind, date: today(), amount: '', gallons: '', vendor: '' };
  const [f, setF] = useState(blank);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setF(blank); setFile(null); setError(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ai = async () => {
    if (!file) return;
    setError(null);
    try {
      const r = await scan.mutateAsync({ kind: 'fuel', files: [file] });
      setF((p) => ({ ...p, date: isoOrEmpty(r.date) || p.date, amount: r.total != null ? String(r.total) : p.amount, gallons: r.gallons != null ? String(r.gallons) : p.gallons, vendor: r.vendor ?? p.vendor }));
    } catch (e) { setError(errorMessage(e)); }
  };
  const submit = async () => {
    if (!vehicle) return;
    const amount = num(f.amount);
    if (amount == null || amount <= 0) { setError('Enter the amount.'); return; }
    setBusy(true); setError(null);
    try {
      const receiptPath = file ? await uploadVehicleFile(vehicle.id, 'files', file, f.kind) : null;
      await add.mutateAsync({ vehicleId: vehicle.id, kind: f.kind, date: f.date || today(), amount, gallons: f.kind === 'fuel' ? num(f.gallons) : null, vendor: f.vendor.trim(), receiptPath });
      onClose();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={`${ownerKinds ? 'Add cost' : 'Add fuel receipt'}${vehicle ? ` · ${vehicle.name}` : ''}`}>
      <div className="space-y-3">
        {ownerKinds && (
          <FormField label="Type">
            <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as VehicleExpenseKind })}>{COST_KINDS.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}</Select>
          </FormField>
        )}
        <div className="flex gap-2"><PhotoPick label="Receipt photo" file={file} onFile={setFile} pdf /></div>
        {f.kind === 'fuel' && <Button fullWidth onClick={() => void ai()} loading={scan.isPending} disabled={!file} icon={<Sparkles className="h-4 w-4" />}>Read with AI</Button>}
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Amount ($)" required><Input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" /></FormField>
          <FormField label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></FormField>
          {f.kind === 'fuel' && <FormField label="Gallons"><Input value={f.gallons} onChange={(e) => setF({ ...f, gallons: e.target.value })} inputMode="decimal" /></FormField>}
          <FormField label={f.kind === 'fuel' ? 'Station' : 'Paid to'}><Input value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} /></FormField>
        </div>
        <ErrorLine error={error} />
        <Actions onCancel={onClose} onSave={() => void submit()} saving={busy} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- report a problem (driver, owner)

export function ReportIssueModal({ open, onClose, vehicle }: { open: boolean; onClose: () => void; vehicle: Vehicle | null }) {
  const report = useReportVehicleIssue();
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setNote(''); setFile(null); setError(null); } }, [open]);

  const submit = async () => {
    if (!vehicle) return;
    if (note.trim().length < 3) { setError('Write what is wrong.'); return; }
    setBusy(true); setError(null);
    try {
      const photoPath = file ? await uploadVehicleFile(vehicle.id, 'files', file, 'problem') : null;
      await report.mutateAsync({ vehicleId: vehicle.id, note: note.trim(), photoPath });
      onClose();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Report a problem${vehicle ? ` · ${vehicle.name}` : ''}`}>
      <div className="space-y-3">
        <FormField label="What is wrong?" required>
          <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Check engine light is on" />
        </FormField>
        <div className="flex gap-2"><PhotoPick label="Photo (optional)" file={file} onFile={setFile} /></div>
        <p className="text-xs text-ink-subtle">The owner gets a notification right away.</p>
        <ErrorLine error={error} />
        <Actions onCancel={onClose} onSave={() => void submit()} saving={busy} label="Send" />
      </div>
    </Modal>
  );
}
