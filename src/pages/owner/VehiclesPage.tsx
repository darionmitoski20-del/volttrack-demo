import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { EmptyState, SkeletonRows } from '@/components/ui/states';
import { useToast } from '@/components/ui/Toast';
import {
  daysUntil, fmtDate, oilInfo, useDeleteVehicle, useDeleteVehicleDoc, useDeleteVehicleExpense, useDeleteVehicleService,
  useSetIssueFixed, useVehicleDocs, useVehicleExpenses, useVehicleIssues, useVehicles, useVehicleServices,
  useVehiclesAllowed, vehicleFileUrl, vehicleFlags, type VehicleFlag,
} from '@/hooks/useVehicles';
import { AddCostModal, AddServiceModal, ReportIssueModal, ScanDocModal, VehicleFormModal } from '@/features/vehicles/VehicleModals';
import type { Vehicle, VehicleService } from '@/lib/database.types';
import { Pill } from '@/features/vehicles/Pill';

const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const shortCode = (name: string) => {
  const w = name.trim().split(/\s+/);
  const digits = name.match(/\d+/)?.[0];
  return ((w[0]?.[0] ?? 'V') + (digits ?? w[1]?.[0] ?? '')).toUpperCase().slice(0, 3);
};

/** Opens a private file in a new tab. */
async function openFile(path: string) {
  const w = window.open('', '_blank');
  const url = await vehicleFileUrl(path);
  if (url && w) w.location.href = url; else w?.close();
}

export function VehiclesPage() {
  const allowed = useVehiclesAllowed();
  const vehicles = useVehicles();
  const services = useVehicleServices();
  const issues = useVehicleIssues();
  const [sel, setSel] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'add' | 'edit' | 'scan' | 'service' | 'cost' | 'issue' | 'delete'>(null);
  const del = useDeleteVehicle();
  const { showToast } = useToast();

  const list = vehicles.data ?? [];
  useEffect(() => { if (!sel && list.length) setSel(list[0]!.id); if (sel && list.length && !list.some((v) => v.id === sel)) setSel(list[0]!.id); }, [list, sel]);
  const v = list.find((x) => x.id === sel) ?? null;

  const flagsBy = useMemo(() => new Map(list.map((x) => [x.id, vehicleFlags(x, services.data ?? [], issues.data ?? [])])), [list, services.data, issues.data]);
  const dueCount = [...flagsBy.values()].reduce((n, f) => n + f.length, 0);

  if (allowed.data === false) {
    return (
      <div className="rounded-2xl border border-navy-100 bg-white p-8 text-center">
        <h1 className="text-lg font-semibold">Vehicles are in Pro and Business</h1>
        <p className="mt-1 text-sm text-ink-muted">Track registration, insurance, inspection, service and fuel for your vans.</p>
        <Link to="/app/settings" className="mt-4 inline-block rounded-xl bg-volt-500 px-4 py-2 text-sm font-bold text-navy-900">Upgrade in Settings</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-navy-900 px-5 py-6 text-white sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Vehicles</h1>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!list.length} onClick={() => setModal('scan')} className="flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-50">
              Scan document
            </button>
            <button type="button" onClick={() => setModal('add')} className="flex h-10 items-center gap-2 rounded-xl bg-volt-500 px-4 text-sm font-bold text-navy-900 hover:bg-volt-400">
              <Plus className="h-4 w-4" /> Van
            </button>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-3 gap-5">
          <Stat label="Vans" value={vehicles.isLoading ? '…' : String(list.length)} />
          <Stat label="Due in 30 days" value={vehicles.isLoading ? '…' : String(dueCount)} warn={dueCount > 0} />
          <MonthCost vehicles={list} />
        </div>
      </section>

      {vehicles.isLoading ? <SkeletonRows rows={3} /> : !list.length ? (
        <EmptyState title="No vans yet" description="Add your vans to get reminders before registration, insurance and inspection run out." action={<Button variant="primary" onClick={() => setModal('add')} icon={<Plus className="h-4 w-4" />}>Add a van</Button>} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((x) => {
              const flags = flagsBy.get(x.id) ?? [];
              const miles = oilInfo(x, services.data ?? []).latestMiles;
              return (
                <button key={x.id} type="button" onClick={() => setSel(x.id)}
                  className={`rounded-2xl border bg-white p-3.5 text-left transition ${x.id === sel ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-navy-100 hover:border-navy-200'}`}>
                  <div className="flex items-center gap-3">
                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-navy-900 text-xs font-extrabold text-white">{shortCode(x.name)}</div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{x.name}</p>
                      <p className="truncate text-xs text-ink-muted">{[x.plate, x.make_model].filter(Boolean).join(' · ') || '—'}</p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {flags.length ? flags.slice(0, 3).map((f) => <Pill key={f.key} tone={f.tone}>{f.text}</Pill>) : <Pill tone="green">All good</Pill>}
                    {flags.length > 3 && <Pill tone="amber">+{flags.length - 3}</Pill>}
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-ink-muted">
                    <span>{x.driver?.full_name ?? 'No driver'}</span>
                    <span>{miles != null ? `${miles.toLocaleString()} mi` : ''}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {v && <VehicleDetail v={v} flags={flagsBy.get(v.id) ?? []} services={(services.data ?? []).filter((s) => s.vehicle_id === v.id)}
            issues={(issues.data ?? []).filter((i) => i.vehicle_id === v.id)}
            onEdit={() => setModal('edit')} onService={() => setModal('service')} onCost={() => setModal('cost')} onDelete={() => setModal('delete')} onIssue={() => setModal('issue')} />}
          <p className="text-xs text-ink-subtle">Reminders 30 and 7 days before each date go to your To do, to you and to the van's driver as notifications.</p>
        </>
      )}

      <VehicleFormModal open={modal === 'add' || modal === 'edit'} onClose={() => setModal(null)} vehicle={modal === 'edit' ? v : null} />
      <ScanDocModal open={modal === 'scan'} onClose={() => setModal(null)} vehicles={list} vehicleId={sel ?? undefined} />
      <AddServiceModal open={modal === 'service'} onClose={() => setModal(null)} vehicle={v} />
      <AddCostModal open={modal === 'cost'} onClose={() => setModal(null)} vehicle={v} ownerKinds />
      <ReportIssueModal open={modal === 'issue'} onClose={() => setModal(null)} vehicle={v} />
      <ConfirmDialog open={modal === 'delete'} title={`Delete ${v?.name ?? 'van'}?`} confirmLabel="Delete for good" loading={del.isPending}
        message="The van, its service history, costs, documents, photos and problems are deleted for good. This can't be undone."
        onCancel={() => setModal(null)}
        onConfirm={() => { if (!v) return; del.mutate(v.id, { onSuccess: () => { setModal(null); setSel(null); }, onError: (e) => showToast('Could not delete', errorMessage(e)) }); }} />
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-navy-300">{label}</p>
      <p className={`mt-1 text-3xl font-extrabold tracking-tight tabular-nums ${warn ? 'text-red-300' : ''}`}>{value}</p>
    </div>
  );
}

/** Sum of this month's costs of all vans (service + fuel + insurance + loan). */
function MonthCost({ vehicles }: { vehicles: Vehicle[] }) {
  const ids = vehicles.map((v) => v.id);
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  const services = useVehicleServices();
  const exp = useAllMonthExpenses(ids, month);
  const svc = (services.data ?? []).filter((s) => s.service_date.startsWith(month)).reduce((n, s) => n + (Number(s.cost) || 0), 0);
  return <Stat label="Vehicle cost this month" value={exp == null ? '…' : money(svc + exp)} />;
}

function useAllMonthExpenses(ids: string[], month: string): number | null {
  // small fleets (1–3 vans): one query per van is fine and reuses the per-van cache
  const q0 = useVehicleExpenses(ids[0]); const q1 = useVehicleExpenses(ids[1]); const q2 = useVehicleExpenses(ids[2]);
  const q3 = useVehicleExpenses(ids[3]); const q4 = useVehicleExpenses(ids[4]); const q5 = useVehicleExpenses(ids[5]);
  const qs = [q0, q1, q2, q3, q4, q5].slice(0, Math.min(ids.length, 6));
  if (qs.some((q) => q.isLoading)) return null;
  return qs.flatMap((q) => q.data ?? []).filter((e) => e.expense_date.startsWith(month)).reduce((n, e) => n + Number(e.amount), 0);
}

function VehicleDetail({ v, flags, services, issues, onEdit, onService, onCost, onDelete, onIssue }: {
  v: Vehicle & { driver: { full_name: string } | null }; flags: VehicleFlag[]; services: VehicleService[];
  issues: (import('@/lib/database.types').VehicleIssue & { reporter: { full_name: string } | null })[];
  onEdit: () => void; onService: () => void; onCost: () => void; onDelete: () => void; onIssue: () => void;
}) {
  const [tab, setTab] = useState<'svc' | 'docs' | 'cost' | 'issues'>('svc');
  const oil = oilInfo(v, services);
  const openIssues = issues.filter((i) => i.status === 'open').length;
  const tabs: [typeof tab, string][] = [['svc', 'Service history'], ['docs', 'Documents'], ['cost', 'Costs'], ['issues', `Problems${openIssues ? ` (${openIssues})` : ''}`]];
  return (
    <section className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <p className="font-semibold text-ink">{v.name}{v.make_model ? ` · ${v.make_model}` : ''}{v.year ? ` ${v.year}` : ''}</p>
          <p className="text-xs text-ink-muted">{v.plate ? `Plate ${v.plate} · ` : ''}driver {v.driver?.full_name ?? '—'}</p>
        </div>
        <Button size="sm" variant="primary" onClick={onService} icon={<Plus className="h-4 w-4" />}>Service</Button>
        <Button size="sm" onClick={onCost} icon={<Plus className="h-4 w-4" />}>Cost</Button>
        <Button size="sm" variant="ghost" onClick={onEdit} icon={<Pencil className="h-4 w-4" />}>Edit</Button>
        <Button size="sm" variant="ghost" onClick={onDelete} className="text-red-600" icon={<Trash2 className="h-4 w-4" />}>Delete</Button>
      </div>
      {flags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{flags.map((f) => <Pill key={f.key} tone={f.tone}>{f.text}</Pill>)}</div>}
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Kv l="Last odometer" n={oil.latestMiles != null ? `${oil.latestMiles.toLocaleString()} mi` : '—'} />
        <Kv l="Next oil change" n={[oil.dueMiles != null ? `${oil.dueMiles.toLocaleString()} mi` : null, oil.dueDate ? fmtDate(oil.dueDate) : null].filter(Boolean).join(' or ') || 'log an oil change'} />
        <Kv l="Registration" n={fmtDate(v.reg_expires)} />
        <Kv l="Insurance" n={fmtDate(v.ins_expires)} />
      </div>
      <div className="mt-3 flex gap-1 overflow-x-auto [scrollbar-width:none] border-b border-navy-100">
        {tabs.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold ${tab === k ? 'border-volt-500 text-ink' : 'border-transparent text-ink-muted'}`}>{l}</button>
        ))}
      </div>
      <div className="pt-3">
        {tab === 'svc' && <ServiceTab services={services} oilMi={v.oil_interval_mi} oilMonths={v.oil_interval_months} />}
        {tab === 'docs' && <DocsTab v={v} />}
        {tab === 'cost' && <CostTab vehicleId={v.id} services={services} />}
        {tab === 'issues' && <IssuesTab issues={issues} onIssue={onIssue} />}
      </div>
    </section>
  );
}

function Kv({ l, n }: { l: string; n: string }) {
  return <div className="rounded-xl bg-navy-50/70 p-2.5"><p className="text-[11px] text-ink-muted">{l}</p><p className="mt-0.5 text-sm font-bold text-ink">{n}</p></div>;
}

function ServiceTab({ services, oilMi, oilMonths }: { services: VehicleService[]; oilMi: number; oilMonths: number }) {
  const del = useDeleteVehicleService();
  const { showToast } = useToast();
  if (!services.length) return <p className="py-4 text-sm text-ink-muted">No service logged yet. Add one with a photo of the shop receipt and the odometer.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-ink-muted"><th className="py-1.5 pr-3 font-medium">Date</th><th className="pr-3 font-medium">Work</th><th className="pr-3 font-medium">Odometer</th><th className="pr-3 font-medium">Shop</th><th className="pr-3 text-right font-medium">Cost</th><th /></tr></thead>
        <tbody>
          {services.map((s) => (
            <tr key={s.id} className="border-t border-navy-50">
              <td className="whitespace-nowrap py-2 pr-3">{fmtDate(s.service_date)}</td>
              <td className="pr-3">{s.work}{s.is_oil_change && <span className="ml-1.5 rounded bg-navy-50 px-1.5 py-0.5 text-[10px] font-bold text-ink-muted">OIL</span>}</td>
              <td className="pr-3 tabular-nums">{s.odometer != null ? s.odometer.toLocaleString() : '—'}</td>
              <td className="pr-3">{s.shop ?? '—'}</td>
              <td className="pr-3 text-right tabular-nums">{s.cost != null ? `$${Number(s.cost).toFixed(2)}` : '—'}</td>
              <td className="whitespace-nowrap text-right">
                {s.receipt_path && <button type="button" onClick={() => void openFile(s.receipt_path!)} className="px-1 text-xs font-semibold text-blue-700">Receipt</button>}
                {s.odometer_path && <button type="button" onClick={() => void openFile(s.odometer_path!)} className="px-1 text-xs font-semibold text-blue-700">Odometer</button>}
                <button type="button" aria-label="Delete" onClick={() => { if (window.confirm('Delete this service record?')) del.mutate(s.id, { onError: (e) => showToast('Could not delete', errorMessage(e)) }); }} className="p-1 text-ink-subtle hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-ink-subtle">Miles are entered with a service. Next oil change: every {oilMi.toLocaleString()} mi or {oilMonths} months, whichever comes first.</p>
    </div>
  );
}

function DocsTab({ v }: { v: Vehicle }) {
  const docs = useVehicleDocs(v.id);
  const del = useDeleteVehicleDoc();
  const [scan, setScan] = useState(false);
  const rows: [string, string | null, string][] = [['Registration', v.reg_expires, 'registration'], ['Insurance', v.ins_expires, 'insurance'], ['Inspection', v.insp_expires, 'inspection']];
  return (
    <div className="space-y-2">
      {rows.map(([label, iso, kind]) => {
        const d = iso ? daysUntil(iso) : null;
        const files = (docs.data ?? []).filter((x) => x.kind === kind);
        return (
          <div key={kind} className="flex flex-wrap items-center gap-3 rounded-xl border border-navy-100 p-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{label}</p>
              <p className="text-xs text-ink-muted">{iso ? `Expires ${fmtDate(iso)}` : 'No date yet'}</p>
            </div>
            {files.map((f) => (
              <span key={f.id} className="flex items-center gap-1">
                <button type="button" onClick={() => void openFile(f.file_path)} className="flex items-center gap-1 rounded-lg bg-navy-50 px-2 py-1 text-xs font-semibold text-ink"><FileText className="h-3.5 w-3.5" /> Photo</button>
                <button type="button" aria-label="Delete photo" onClick={() => { if (window.confirm('Delete this photo?')) del.mutate(f); }} className="p-1 text-ink-subtle hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </span>
            ))}
            {d != null && <Pill tone={d <= 7 ? 'red' : d <= 30 ? 'amber' : 'green'}>{d < 0 ? 'expired' : `${d} days`}</Pill>}
          </div>
        );
      })}
      <Button size="sm" onClick={() => setScan(true)}>Scan a document</Button>
      <p className="text-xs text-ink-subtle">Photos are seen only by you. The driver sees only the dates.</p>
      <ScanDocModal open={scan} onClose={() => setScan(false)} vehicles={[v]} vehicleId={v.id} />
    </div>
  );
}

function CostTab({ vehicleId, services }: { vehicleId: string; services: VehicleService[] }) {
  const exp = useVehicleExpenses(vehicleId);
  const del = useDeleteVehicleExpense();
  const month = new Date().toLocaleDateString('en-CA').slice(0, 7);
  const m = (exp.data ?? []).filter((e) => e.expense_date.startsWith(month));
  const fuel = m.filter((e) => e.kind === 'fuel').reduce((n, e) => n + Number(e.amount), 0);
  const insLoan = m.filter((e) => e.kind === 'insurance' || e.kind === 'loan').reduce((n, e) => n + Number(e.amount), 0);
  const other = m.filter((e) => e.kind === 'other').reduce((n, e) => n + Number(e.amount), 0);
  const svc = services.filter((s) => s.service_date.startsWith(month)).reduce((n, s) => n + (Number(s.cost) || 0), 0);
  const total = fuel + insLoan + other + svc;
  const bars: [string, number, string][] = [['Fuel', fuel, 'bg-blue-600'], ['Service & repairs', svc, 'bg-volt-500'], ['Insurance & loan payment', insLoan, 'bg-navy-400'], ['Other', other, 'bg-navy-200']];
  const label: Record<string, string> = { fuel: 'Fuel', insurance: 'Insurance', loan: 'Loan / lease', other: 'Other' };
  return (
    <div>
      <p className="text-sm text-ink-muted">This month: <b className="text-base text-ink">{money(total)}</b></p>
      <div className="mt-2 space-y-2.5">
        {bars.filter(([, n], i) => i < 3 || n > 0).map(([l, n, c]) => (
          <div key={l}>
            <div className="flex justify-between text-sm"><span>{l}</span><b className="tabular-nums">{money(n)}</b></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-navy-50"><div className={`h-full rounded-full ${c}`} style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></div>
          </div>
        ))}
      </div>
      {(exp.data ?? []).length > 0 && (
        <table className="mt-4 w-full text-sm">
          <thead><tr className="text-left text-xs text-ink-muted"><th className="py-1.5 pr-3 font-medium">Date</th><th className="pr-3 font-medium">Type</th><th className="pr-3 font-medium">Where</th><th className="pr-3 text-right font-medium">Amount</th><th /></tr></thead>
          <tbody>
            {(exp.data ?? []).slice(0, 30).map((e) => (
              <tr key={e.id} className="border-t border-navy-50">
                <td className="whitespace-nowrap py-2 pr-3">{fmtDate(e.expense_date)}</td>
                <td className="pr-3">{label[e.kind]}{e.gallons ? ` · ${Number(e.gallons)} gal` : ''}</td>
                <td className="pr-3">{e.vendor ?? '—'}</td>
                <td className="pr-3 text-right tabular-nums">${Number(e.amount).toFixed(2)}</td>
                <td className="whitespace-nowrap text-right">
                  {e.receipt_path && <button type="button" onClick={() => void openFile(e.receipt_path!)} className="px-1 text-xs font-semibold text-blue-700">Receipt</button>}
                  <button type="button" aria-label="Delete" onClick={() => { if (window.confirm('Delete this cost?')) del.mutate(e.id); }} className="p-1 text-ink-subtle hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function IssuesTab({ issues, onIssue }: { issues: (import('@/lib/database.types').VehicleIssue & { reporter: { full_name: string } | null })[]; onIssue: () => void }) {
  const fix = useSetIssueFixed();
  return (
    <div className="space-y-2">
      {!issues.length && <p className="py-2 text-sm text-ink-muted">No problems reported.</p>}
      {issues.map((i) => (
        <div key={i.id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${i.status === 'open' ? 'border-red-200 bg-red-50/50' : 'border-navy-100'}`}>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{i.note}</p>
            <p className="text-xs text-ink-muted">{i.reporter?.full_name ?? '—'} · {new Date(i.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{i.status === 'fixed' && i.fixed_at ? ` · fixed ${fmtDate(i.fixed_at)}` : ''}</p>
          </div>
          {i.photo_path && <button type="button" onClick={() => void openFile(i.photo_path!)} className="text-xs font-semibold text-blue-700">Photo</button>}
          {i.status === 'open' ? <Button size="sm" variant="success" loading={fix.isPending && fix.variables === i.id} onClick={() => fix.mutate(i.id)}>Mark fixed</Button> : <Pill tone="green">Fixed</Pill>}
        </div>
      ))}
      <Button size="sm" variant="ghost" onClick={onIssue}>Log a problem</Button>
    </div>
  );
}
