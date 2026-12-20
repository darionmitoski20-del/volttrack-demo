import { useState } from 'react';
import { Fuel, TriangleAlert, Wrench } from 'lucide-react';
import { EmptyState, SkeletonRows } from '@/components/ui/states';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { daysUntil, fmtDate, oilInfo, useVehicleIssues, useVehicles, useVehicleServices, vehicleFlags } from '@/hooks/useVehicles';
import { AddCostModal, AddServiceModal, ReportIssueModal } from '@/features/vehicles/VehicleModals';
import { Pill } from '@/features/vehicles/Pill';

/** The driver's van: dates only (no document photos), add service / fuel, report a problem. */
export function MyVehiclePage() {
  const { userId } = useCompanyContext();
  const vehicles = useVehicles();
  const services = useVehicleServices();
  const issues = useVehicleIssues();
  const [modal, setModal] = useState<null | 'service' | 'fuel' | 'issue'>(null);
  const mine = (vehicles.data ?? []).filter((v) => v.driver_id === userId);
  const [pick, setPick] = useState(0);
  const v = mine[pick] ?? mine[0] ?? null;

  if (vehicles.isLoading) return <SkeletonRows rows={3} />;
  if (!v) return <EmptyState title="No van assigned to you" description="When the owner gives you a van, it shows up here." />;

  const flags = vehicleFlags(v, services.data ?? [], issues.data ?? []);
  const oil = oilInfo(v, services.data ?? []);
  const myIssues = (issues.data ?? []).filter((i) => i.vehicle_id === v.id).slice(0, 5);
  const dates: [string, string | null][] = [['Registration', v.reg_expires], ['Insurance', v.ins_expires], ['Inspection', v.insp_expires]];

  return (
    <div className="mx-auto max-w-md space-y-4">
      {mine.length > 1 && (
        <div className="flex gap-2">{mine.map((x, i) => <button key={x.id} type="button" onClick={() => setPick(i)} className={`rounded-xl px-3 py-1.5 text-sm font-semibold ${x.id === v.id ? 'bg-navy-900 text-white' : 'bg-white text-ink'}`}>{x.name}</button>)}</div>
      )}
      <section className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
        <p className="text-lg font-semibold text-ink">{v.name}{v.make_model ? ` · ${v.make_model}` : ''}</p>
        <p className="text-sm text-ink-muted">{v.plate ?? ''} · your van</p>
        {flags.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{flags.map((f) => <Pill key={f.key} tone={f.tone}>{f.text}</Pill>)}</div>}

        <h2 className="mt-5 text-sm font-semibold text-ink">Dates</h2>
        <div className="mt-1 divide-y divide-navy-50 text-sm">
          {dates.map(([l, iso]) => {
            const d = iso ? daysUntil(iso) : null;
            return (
              <div key={l} className="flex items-center justify-between py-2.5">
                <span>{l}</span>
                <span className={`font-semibold ${d != null && d <= 7 ? 'text-red-600' : d != null && d <= 30 ? 'text-amber-700' : 'text-ink'}`}>{fmtDate(iso)}</span>
              </div>
            );
          })}
          <div className="flex items-center justify-between py-2.5">
            <span>Next oil change</span>
            <span className="font-semibold">{[oil.dueMiles != null ? `${oil.dueMiles.toLocaleString()} mi` : null, oil.dueDate ? fmtDate(oil.dueDate) : null].filter(Boolean).join(' or ') || '—'}</span>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <Big icon={<Wrench className="h-5 w-5" />} title="Add service" sub="Shop receipt + photo of the odometer — AI fills it in" onClick={() => setModal('service')} />
          <Big icon={<Fuel className="h-5 w-5" />} title="Add fuel receipt" sub="Photo — AI reads gallons and price" onClick={() => setModal('fuel')} />
          <Big icon={<TriangleAlert className="h-5 w-5" />} title="Report a problem" sub="Photo + note, goes straight to the owner" onClick={() => setModal('issue')} danger />
        </div>
      </section>

      {myIssues.length > 0 && (
        <section className="rounded-2xl border border-navy-100 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold">Problems you reported</h2>
          <div className="mt-2 divide-y divide-navy-50 text-sm">
            {myIssues.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">{i.note}</span>
                <Pill tone={i.status === 'open' ? 'amber' : 'green'}>{i.status === 'open' ? 'Open' : 'Fixed'}</Pill>
              </div>
            ))}
          </div>
        </section>
      )}

      <AddServiceModal open={modal === 'service'} onClose={() => setModal(null)} vehicle={v} />
      <AddCostModal open={modal === 'fuel'} onClose={() => setModal(null)} vehicle={v} ownerKinds={false} />
      <ReportIssueModal open={modal === 'issue'} onClose={() => setModal(null)} vehicle={v} />
    </div>
  );
}

function Big({ icon, title, sub, onClick, danger }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl border bg-white p-3.5 text-left hover:bg-navy-50 ${danger ? 'border-red-200 text-red-700' : 'border-navy-100 text-ink'}`}>
      {icon}
      <span><span className="block text-sm font-bold">{title}</span><span className="block text-xs font-normal text-ink-muted">{sub}</span></span>
    </button>
  );
}
