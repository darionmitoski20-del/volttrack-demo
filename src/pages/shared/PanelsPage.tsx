import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Download, FileDown, MapPin, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useJobSite } from '@/hooks/useJobSites';
import {
  AMPS, BRANDS, BREAKER_TYPES, SPACES, SYSTEMS, breakerAt, circuitLabel, phaseOf,
  useAiPanels, useDeleteBreaker, useDeletePanel, useImportAiPanels, usePanelLinks, usePanels, useSaveBreaker, useSavePanel,
  type PanelInput, type PanelWithBreakers,
} from '@/hooks/usePanels';
import type { PanelBreaker } from '@/lib/database.types';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { FormField, Input, Select } from '@/components/ui/form';
import { EmptyState, SkeletonRows } from '@/components/ui/states';

/** Panels of a job site: the panel drawn as it looks, tap a breaker to label it, tap + to add one. Everyone on the job can write. */
export function PanelsPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { role } = useCompanyContext();
  const isOwner = role === 'owner';
  const base = isOwner ? `/app/job-sites/${id}` : `/me/job-sites/${id}`;
  const site = useJobSite(id);
  const panels = usePanels(id);
  const links = usePanelLinks(id);
  const ai = useAiPanels(id);
  const importAi = useImportAiPanels(id);
  const delPanel = useDeletePanel();
  const [panelForm, setPanelForm] = useState<{ open: boolean; panel?: PanelWithBreakers }>({ open: false });
  const [confirmDel, setConfirmDel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = panels.data ?? [];
  const panelId = params.get('panel') ?? list[0]?.id ?? null;
  const P = list.find((p) => p.id === panelId) ?? list[0];
  const sel = Number(params.get('n')) || null;
  const setSel = (n: number | null, pid = P?.id) => {
    const q = new URLSearchParams(params);
    if (pid) q.set('panel', pid);
    if (n) q.set('n', String(n)); else q.delete('n');
    setParams(q, { replace: true });
  };

  const linkCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of links.data ?? []) m.set(l.breaker_id, (m.get(l.breaker_id) ?? 0) + 1);
    return m;
  }, [links.data]);

  const newFromPlan = (ai.data ?? []).filter((a) => !list.some((p) => p.name.trim().toUpperCase() === String(a.name ?? '').trim().toUpperCase()));

  const runImport = () => {
    setError(null);
    importAi.mutate(newFromPlan, { onError: (e) => setError(errorMessage(e, 'Could not add the panels.')) });
  };

  return (
    <div className="space-y-4">
      <Link to={isOwner ? base : '/me/job-sites'} className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {site.data?.name ?? 'Job site'}
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">Panels</h1>
          <p className="text-sm text-ink-muted">Tap a breaker to write what it feeds. Tap + on an empty space to add a breaker.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {newFromPlan.length > 0 && (
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} loading={importAi.isPending} onClick={runImport}>
              Add {newFromPlan.length} from plan
            </Button>
          )}
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setPanelForm({ open: true })}>New panel</Button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {panels.isLoading ? (
        <Card><CardBody><SkeletonRows rows={5} /></CardBody></Card>
      ) : !P ? (
        <Card>
          <EmptyState
            icon={Zap}
            title="No panels yet"
            description={newFromPlan.length ? `Plan Reader found ${newFromPlan.length} panel schedules on the drawings. Add them, or make a panel by hand.` : 'Make a panel (name, voltage, spaces), then label the breakers.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {newFromPlan.length > 0 && <Button variant="primary" loading={importAi.isPending} onClick={runImport}>Add {newFromPlan.length} from plan</Button>}
                <Button variant={newFromPlan.length ? 'secondary' : 'primary'} icon={<Plus className="h-4 w-4" />} onClick={() => setPanelForm({ open: true })}>New panel</Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Panels">
            {list.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={p.id === P.id}
                onClick={() => setSel(null, p.id)}
                className={cn('shrink-0 rounded-full px-4 py-2 text-sm font-semibold', p.id === P.id ? 'bg-navy-900 text-white' : 'border border-navy-200 bg-white text-ink hover:bg-navy-50')}
              >
                {p.name}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
            <span>{[P.system, `${P.spaces} spaces`, P.main, P.brand, P.location].filter(Boolean).join(' · ')}</span>
            <button type="button" className="inline-flex items-center gap-1 font-semibold text-ink underline" onClick={() => setPanelForm({ open: true, panel: P })}><Pencil className="h-3.5 w-3.5" /> Edit panel</button>
            {isOwner && <button type="button" className="inline-flex items-center gap-1 font-semibold text-red-600 underline" onClick={() => setConfirmDel(true)}><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <PanelFront panel={P} sel={sel} onPick={(n) => setSel(n)} />
            <BreakerEditor key={`${P.id}-${sel}`} panel={P} n={sel} base={base} linked={linkCount} onDone={(n) => setSel(n)} />
          </div>

          <Directory panel={P} siteName={site.data?.name ?? ''} linked={linkCount} onPick={(n) => setSel(n)} />
        </>
      )}

      <PanelFormModal
        open={panelForm.open}
        panel={panelForm.panel}
        jobSiteId={id}
        onClose={() => setPanelForm({ open: false })}
        onSaved={(pid) => setSel(null, pid)}
        onDelete={isOwner ? () => { setPanelForm({ open: false }); setConfirmDel(true); } : undefined}
      />
      <ConfirmDialog
        open={confirmDel}
        title={`Delete panel ${P?.name ?? ''}?`}
        message="The panel, all its breakers and their links to the plan are deleted."
        confirmLabel="Delete"
        loading={delPanel.isPending}
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => P && delPanel.mutate(P.id, { onSuccess: () => { setConfirmDel(false); setParams({}, { replace: true }); } })}
      />
    </div>
  );
}

/** The panel as it looks with the dead front on: main on top, two columns of breakers, phases between. */
function PanelFront({ panel, sel, onPick }: { panel: PanelWithBreakers; sel: number | null; onPick: (n: number) => void }) {
  const rows = panel.spaces / 2;
  const slot = (n: number) => {
    const b = breakerAt(panel.breakers, n);
    if (!b) {
      return (
        <div className="relative h-9">
          <button
            type="button"
            onClick={() => onPick(n)}
            aria-label={`Add a breaker in space ${n}`}
            className={cn('absolute inset-x-0 inset-y-[3px] grid place-items-center rounded border-[1.5px] border-dashed text-base font-extrabold', sel === n ? 'border-volt-500 bg-volt-500/15 text-amber-700' : 'border-slate-400 text-slate-500 hover:border-volt-500 hover:bg-volt-500/10')}
          >
            +
          </button>
        </div>
      );
    }
    if (b.n !== n) return <div className="h-9" />;
    if (b.type === 'Space') {
      return (
        <div className="relative h-9">
          <button type="button" onClick={() => onPick(n)} className="absolute inset-x-0 inset-y-[3px] rounded border-[1.5px] border-slate-400 text-[10px] font-bold text-slate-500">SPACE</button>
        </div>
      );
    }
    const h = 36 * b.poles - 4;
    const tb = BREAKER_TYPES[b.type];
    return (
      <div className="relative h-9">
        <button
          type="button"
          onClick={() => onPick(n)}
          title={`${circuitLabel(b)}: ${b.description || b.type}`}
          className={cn('absolute inset-x-0 top-[2px] flex items-center gap-1.5 rounded px-1.5 text-left transition-shadow', sel === n ? 'ring-[3px] ring-volt-500' : 'hover:ring-2 hover:ring-volt-500/60')}
          style={{ height: h, background: 'linear-gradient(#30353d,#1a1d22)', boxShadow: '0 2px 3px #0006, inset 0 1px 0 #ffffff22' }}
        >
          {b.poles > 1 && <span className="absolute w-1 rounded bg-slate-500" style={{ left: 23, top: 8, height: h - 16 }} aria-hidden />}
          {tb && <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: tb }} aria-hidden />}
          <span className="h-4 w-[34px] shrink-0 rounded-sm text-center text-[10px] font-extrabold leading-4 text-slate-100" style={{ background: 'linear-gradient(#5a616b,#3a3f47)' }}>{b.amps}</span>
          <span className="min-w-0 flex-1 overflow-hidden text-[10px] font-semibold leading-tight text-slate-300">
            <span className="block truncate">{b.description || (b.type === 'Spare' ? 'Spare' : '')}</span>
            {b.room && <span className="block truncate text-slate-400">{b.room}</span>}
          </span>
        </button>
      </div>
    );
  };

  return (
    <div className="flex justify-center rounded-2xl p-3 sm:p-5" style={{ background: 'radial-gradient(120% 90% at 50% 0%,#dfe5ef,#c9d1de)' }}>
      <div className="w-full max-w-[520px] rounded-lg p-3 sm:p-5" style={{ background: 'linear-gradient(160deg,#c7ccd3,#a9afb8)', boxShadow: '0 18px 40px #0004, inset 0 0 0 3px #9aa1ab, inset 0 0 0 8px #d5d9df' }}>
        <div className="rounded p-2.5 sm:p-3" style={{ background: 'linear-gradient(170deg,#e9ecef,#cfd4da)', boxShadow: 'inset 0 2px 6px #0003' }}>
          <div className="mb-1.5 flex justify-between text-[11px] font-extrabold tracking-wide text-slate-700">
            <span>{panel.name}</span><span>{panel.system}</span>
          </div>
          {panel.main && (
            <div className="mx-auto mb-3 grid h-14 w-40 place-items-center rounded text-[11px] font-bold text-slate-200" style={{ background: 'linear-gradient(#2a2e35,#15181d)', boxShadow: '0 3px 6px #0005' }}>
              <div className="text-center"><span className="mx-auto mb-1 block h-3.5 w-14 rounded-sm bg-slate-600" />{panel.main}</div>
            </div>
          )}
          <div className="grid gap-x-1" style={{ gridTemplateColumns: '24px minmax(0,1fr) 16px minmax(0,1fr) 24px' }}>
            {Array.from({ length: rows }, (_, r) => {
              const L = 2 * r + 1, R = 2 * r + 2;
              return (
                <div key={r} className="contents">
                  <div className="flex h-9 items-center justify-center text-xs font-extrabold text-slate-600">{L}</div>
                  {slot(L)}
                  <div className="flex h-9 items-center justify-center text-[10px] font-extrabold text-slate-500">{phaseOf(panel.system, L)}</div>
                  {slot(R)}
                  <div className="flex h-9 items-center justify-center text-xs font-extrabold text-slate-600">{R}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function BreakerEditor({ panel, n, base, linked, onDone }: { panel: PanelWithBreakers; n: number | null; base: string; linked: Map<string, number>; onDone: (n: number | null) => void }) {
  const save = useSaveBreaker();
  const del = useDeleteBreaker();
  const b = n ? panel.breakers.find((x) => x.n === n) : undefined;
  const [f, setF] = useState({
    description: b?.description ?? '', room: b?.room ?? '', amps: String(b?.amps ?? 20), poles: String(b?.poles ?? 1),
    type: b?.type ?? 'Standard', brand: b?.brand ?? panel.brand ?? '', model: b?.model ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (saved) { const t = setTimeout(() => setSaved(false), 2000); return () => clearTimeout(t); } }, [saved]);

  if (!n) {
    return (
      <Card>
        <CardBody className="space-y-2 text-center">
          <h2 className="text-lg font-semibold">{panel.name}</h2>
          <p className="text-sm text-ink-muted">{panel.system}{panel.location ? ` · ${panel.location}` : ''}</p>
          <p className="py-6 text-sm text-ink-muted">Tap a breaker to write what it feeds, or tap <b>+</b> on an empty space to add one, e.g. <b>GFCI receptacles · Rm 212 → breaker 2</b>.</p>
        </CardBody>
      </Card>
    );
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const poles = Number(f.poles);
  const phases = Array.from({ length: poles }, (_, i) => phaseOf(panel.system, n + 2 * i)).join('');
  const devices = b ? linked.get(b.id) ?? 0 : 0;

  const submit = () => {
    setError(null);
    for (let i = 1; i < poles; i++) {
      const s = n + 2 * i;
      if (s > panel.spaces) return setError('Not enough spaces below for that many poles.');
      const o = breakerAt(panel.breakers, s);
      if (o && o.n !== n) return setError(`Space ${s} is taken by breaker ${o.n}.`);
    }
    save.mutate(
      {
        panelId: panel.id, id: b?.id,
        input: { n, poles, amps: Number(f.amps), type: f.type, description: f.description.trim() || null, room: f.room.trim() || null, brand: f.brand || null, model: f.model.trim() || null },
      },
      { onSuccess: () => setSaved(true), onError: (e) => setError(errorMessage(e, 'Could not save.')) },
    );
  };

  return (
    <Card>
      <CardBody className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">{b ? `Breaker ${circuitLabel(b)}` : `Add breaker in space ${n}`}</h2>
          <p className="text-sm text-ink-muted">{panel.name} · phase {phases} · {poles}P {f.amps}A</p>
        </div>
        <FormField label="What it feeds" htmlFor="b-desc"><Input id="b-desc" value={f.description} onChange={set('description')} placeholder="e.g. GFCI receptacles" /></FormField>
        <FormField label="Room / area" htmlFor="b-room"><Input id="b-room" value={f.room} onChange={set('room')} placeholder="e.g. Rm 212" /></FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Amps" htmlFor="b-amps"><Select id="b-amps" value={f.amps} onChange={set('amps')}>{[...new Set([...AMPS, Number(f.amps)])].sort((a, z) => a - z).map((a) => <option key={a} value={a}>{a}</option>)}</Select></FormField>
          <FormField label="Poles" htmlFor="b-poles"><Select id="b-poles" value={f.poles} onChange={set('poles')}>{[1, 2, 3].map((p) => <option key={p} value={p}>{p}</option>)}</Select></FormField>
          <FormField label="Breaker type" htmlFor="b-type"><Select id="b-type" value={f.type} onChange={set('type')}>{Object.keys(BREAKER_TYPES).map((t) => <option key={t}>{t}</option>)}</Select></FormField>
          <FormField label="Brand" htmlFor="b-brand"><Select id="b-brand" value={f.brand} onChange={set('brand')}><option value="">—</option>{BRANDS.map((x) => <option key={x}>{x}</option>)}</Select></FormField>
        </div>
        <FormField label="Model / catalog #" htmlFor="b-model"><Input id="b-model" value={f.model} onChange={set('model')} placeholder="as printed on the breaker" /></FormField>
        {b && (
          <p className="rounded-xl bg-navy-50 px-3 py-2 text-sm text-ink">
            {devices ? <><b>{devices} devices</b> on the plan are on this breaker.</> : 'No devices on the plan linked yet. Tap “Pick on plan” and tap them.'}
          </p>
        )}
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={save.isPending} onClick={submit}>{saved ? 'Saved ✓' : b ? 'Save' : 'Add breaker'}</Button>
          {b && (
            <>
              <Link to={`${base}/plans?pick=${b.id}`} className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-navy-200 px-4 text-sm font-semibold hover:bg-navy-50"><MapPin className="h-4 w-4" /> Pick on plan</Link>
              {devices > 0 && <Link to={`${base}/plans?circuit=${b.id}`} className="inline-flex h-11 items-center rounded-xl border border-navy-200 px-4 text-sm font-semibold hover:bg-navy-50">Show on plan</Link>}
              <Button variant="ghost" className="text-red-600" loading={del.isPending} onClick={() => del.mutate(b.id, { onSuccess: () => onDone(null) })}>Remove</Button>
            </>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

function Directory({ panel, siteName, linked, onPick }: { panel: PanelWithBreakers; siteName: string; linked: Map<string, number>; onPick: (n: number) => void }) {
  const pdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    doc.setFont('helvetica', 'bold').setFontSize(16).text(`Panel ${panel.name} – Circuit Directory`, 40, 48);
    doc.setFont('helvetica', 'normal').setFontSize(10).text([panel.system, panel.main, panel.brand, panel.location, siteName].filter(Boolean).join(' · '), 40, 66);
    const cell = (n: number): [string, string, string] => {
      const b = breakerAt(panel.breakers, n);
      if (!b) return [String(n), '', ''];
      if (b.n !== n) return [String(n), '↑', ''];
      const what = b.type === 'Space' ? 'SPACE' : b.type === 'Spare' ? 'SPARE' : [b.description, b.room].filter(Boolean).join(' – ') + (b.type !== 'Standard' ? ` (${b.type})` : '');
      return [String(n), what, `${b.poles}P ${b.amps}A`];
    };
    const body = Array.from({ length: panel.spaces / 2 }, (_, r) => [...cell(2 * r + 1), ...cell(2 * r + 2)]);
    autoTable(doc, {
      startY: 80,
      head: [['#', 'Feeds', 'Breaker', '#', 'Feeds', 'Breaker']],
      body,
      styles: { fontSize: 8, cellPadding: 3, lineColor: [150, 150, 150], lineWidth: 0.5 },
      headStyles: { fillColor: [13, 21, 38] },
      columnStyles: { 0: { cellWidth: 22, halign: 'center', fontStyle: 'bold' }, 2: { cellWidth: 46 }, 3: { cellWidth: 22, halign: 'center', fontStyle: 'bold' }, 5: { cellWidth: 46 } },
    });
    doc.save(`Panel-${panel.name}-directory.pdf`);
  };

  return (
    <Card>
      <CardBody>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Panel directory</h2>
          <Button variant="primary" size="sm" icon={<FileDown className="h-4 w-4" />} onClick={pdf}>Directory PDF</Button>
        </div>
        {panel.breakers.length === 0 ? (
          <p className="text-sm text-ink-muted">No breakers yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs uppercase tracking-wide text-ink-subtle"><th className="py-2 pr-2">#</th><th className="py-2 pr-2">Feeds</th><th className="py-2 pr-2">Room</th><th className="py-2 pr-2">Plan</th><th className="py-2 text-right">Breaker</th></tr></thead>
              <tbody className="divide-y divide-navy-100">
                {panel.breakers.map((b: PanelBreaker) => (
                  <tr key={b.id} className="cursor-pointer hover:bg-navy-50/60" onClick={() => { onPick(b.n); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                    <td className="py-2 pr-2 font-bold">{circuitLabel(b)}</td>
                    <td className="py-2 pr-2">
                      {b.description || <span className="text-ink-subtle">{b.type === 'Spare' || b.type === 'Space' ? b.type : '—'}</span>}
                      {b.type !== 'Standard' && b.type !== 'Spare' && b.type !== 'Space' && <span className="ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ background: BREAKER_TYPES[b.type] || '#e5e7eb', color: b.type === 'GFCI' ? '#333' : '#fff' }}>{b.type}</span>}
                    </td>
                    <td className="py-2 pr-2 text-ink-muted">{b.room}</td>
                    <td className="py-2 pr-2 text-ink-muted">{linked.get(b.id) ? `${linked.get(b.id)} devices` : ''}</td>
                    <td className="whitespace-nowrap py-2 text-right">{b.poles}P {b.amps}A<span className="block text-xs text-ink-subtle">{[b.brand, b.model].filter(Boolean).join(' ')}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function PanelFormModal({ open, panel, jobSiteId, onClose, onSaved, onDelete }: { open: boolean; panel?: PanelWithBreakers; jobSiteId: string; onClose: () => void; onSaved: (id: string) => void; onDelete?: () => void }) {
  const save = useSavePanel(jobSiteId);
  const [f, setF] = useState<PanelInput>({ name: '', system: SYSTEMS[1]!.id, spaces: 42, main: 'MLO 225A', brand: 'Siemens', location: '' });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setF(panel ? { name: panel.name, system: panel.system, spaces: panel.spaces, main: panel.main, brand: panel.brand, location: panel.location } : { name: '', system: SYSTEMS[1]!.id, spaces: 42, main: 'MLO 225A', brand: 'Siemens', location: '' });
  }, [open, panel]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!f.name.trim()) return setError('Give the panel a name, e.g. LP-2A.');
    if (panel) {
      const last = Math.max(0, ...panel.breakers.map((b) => b.n + 2 * (b.poles - 1)));
      if (last > f.spaces) return setError(`Breaker ${last} would not fit in ${f.spaces} spaces.`);
    }
    save.mutate(
      { id: panel?.id, input: { ...f, name: f.name.trim(), main: f.main?.trim() || null, location: f.location?.trim() || null, brand: f.brand || null } },
      { onSuccess: (id) => { onClose(); onSaved(id); }, onError: (er) => setError(errorMessage(er, 'Could not save.')) },
    );
  };

  return (
    <Modal open={open} onClose={onClose} title={panel ? `Edit ${panel.name}` : 'New panel'} className="max-w-lg">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormField label="Panel name" htmlFor="p-name" required><Input id="p-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. LP-2A" /></FormField>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Voltage" htmlFor="p-sys"><Select id="p-sys" value={f.system} onChange={(e) => setF({ ...f, system: e.target.value })}>{SYSTEMS.map((s) => <option key={s.id}>{s.id}</option>)}</Select></FormField>
          <FormField label="Spaces" htmlFor="p-sp"><Select id="p-sp" value={f.spaces} onChange={(e) => setF({ ...f, spaces: Number(e.target.value) })}>{[...new Set([...SPACES, f.spaces])].sort((a, z) => a - z).map((s) => <option key={s} value={s}>{s}</option>)}</Select></FormField>
          <FormField label="Main" htmlFor="p-main"><Input id="p-main" value={f.main ?? ''} onChange={(e) => setF({ ...f, main: e.target.value })} placeholder="MLO 225A or Main 400A" /></FormField>
          <FormField label="Brand" htmlFor="p-brand"><Select id="p-brand" value={f.brand ?? ''} onChange={(e) => setF({ ...f, brand: e.target.value })}><option value="">—</option>{BRANDS.map((b) => <option key={b}>{b}</option>)}</Select></FormField>
        </div>
        <FormField label="Location" htmlFor="p-loc"><Input id="p-loc" value={f.location ?? ''} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Elec. room 2E5" /></FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {panel && onDelete && (
            <Button type="button" variant="ghost" className="mr-auto text-red-600" icon={<Trash2 className="h-4 w-4" />} onClick={onDelete}>Delete panel</Button>
          )}
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={save.isPending}>{panel ? 'Save' : 'Create panel'}</Button>
        </div>
      </form>
    </Modal>
  );
}
