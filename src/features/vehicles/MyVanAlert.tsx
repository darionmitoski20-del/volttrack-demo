import { Link } from 'react-router-dom';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useVehicles, useVehicleServices, vehicleFlags } from '@/hooks/useVehicles';

/** Employee home: shows the driver's van when something is due within 30 days. Nothing when all is fine. */
export function MyVanAlert() {
  const { userId } = useCompanyContext();
  const vehicles = useVehicles();
  const services = useVehicleServices();
  const mine = (vehicles.data ?? []).filter((v) => v.driver_id === userId);
  const rows = mine.flatMap((v) => vehicleFlags(v, services.data ?? []).map((f) => ({ v, f })));
  if (!rows.length) return null;
  const red = rows.some((r) => r.f.tone === 'red');
  return (
    <Link to="/me/vehicle" className={`block rounded-2xl border p-4 ${red ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}`}>
      <p className={`text-sm font-semibold ${red ? 'text-red-800' : 'text-amber-900'}`}>Your van</p>
      <ul className="mt-1 space-y-0.5 text-sm text-ink">
        {rows.slice(0, 3).map(({ v, f }) => <li key={v.id + f.key}>{mine.length > 1 ? `${v.name}: ` : ''}{f.text}</li>)}
      </ul>
    </Link>
  );
}
