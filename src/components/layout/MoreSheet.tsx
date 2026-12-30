import { Link } from 'react-router-dom';
import { MessageSquare, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/lib/datetime';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useMyHoursSummary } from '@/hooks/useMyHoursSummary';
import { useTimesheets } from '@/hooks/useTimesheets';
import { useMyManager } from '@/hooks/useManagers';
import { useVehicleIssues, useVehicles, useVehicleServices, vehicleFlags } from '@/hooks/useVehicles';
import type { NavItem } from './nav';
import { SwitchView } from './Sidebar';

// what each page is, in a few words (shown under the name)
const SUB: Record<string, string> = {
  '/me/time-entries': 'Shifts', '/me/timesheets': 'Send week', '/me/calendar': 'Month',
  '/me/job-sites': 'Your sites', '/me/inspections': 'Upcoming', '/me/stats': 'Your month',
  '/me/materials': 'Receipts', '/me/storage': 'Shop stock', '/me/schedule': 'Where you go', '/app/schedule': 'Who goes where', '/app/storage': 'Shop stock', '/me/bender': 'Offsets', '/me/vehicle': 'Dates',
  '/app/live-hours': 'Working now', '/app/bids': 'Due dates', '/app/timesheets': 'Approve',
  '/app/inspections': 'Schedule', '/app/materials': 'Receipts', '/app/vehicles': 'Vans',
  '/me/crew': 'Your people', '/me/crew/hours': 'Timesheets', '/me/crew/schedule': 'Who goes where',
  '/app/reports': 'Export', '/app/analysis': 'Trends', '/app/chat': 'Team chat', '/app/settings': 'Company',
};
// which group a page goes in; anything not listed goes to the first group
const TOOLS = new Set(['/me/storage', '/me/materials', '/me/bender', '/me/vehicle', '/app/reports', '/app/analysis', '/app/chat', '/app/settings']);

/** "More" on phones: a sheet from the bottom with tiles in 3 columns. */
export function MoreSheet({ items, onClose, onFeedback }: { items: NavItem[]; onClose: () => void; onFeedback: () => void }) {
  const { role, profile } = useAuth();
  const isOwner = role === 'owner';
  const status = useStatus(isOwner);
  const pages = items.filter((i) => !/\/profile$/.test(i.to));
  const groups: [string, NavItem[]][] = [
    ...(isOwner ? [] : [['My crew', pages.filter((i) => i.group === 'My crew')] as [string, NavItem[]]]),
    [isOwner ? 'Company' : 'My work', pages.filter((i) => !TOOLS.has(i.to) && i.group !== 'My crew')],
    [isOwner ? 'Tools and settings' : 'Tools', pages.filter((i) => TOOLS.has(i.to))],
  ];
  const name = profile?.full_name ?? 'Profile';
  const initials = name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden" role="dialog" aria-modal="true" aria-label="More">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-navy-900/45" onClick={onClose} />
      <div className="relative max-h-[88vh] overflow-y-auto rounded-t-[28px] bg-[#f6f7fb] px-[18px] pt-3" style={{ paddingBottom: 'max(1.75rem, env(safe-area-inset-bottom))' }}>
        <div className="mx-auto h-[5px] w-10 rounded-full bg-[#c9cfdb]" />
        <div className="mt-3 flex items-center justify-between">
          <h2 className="text-[22px] font-extrabold text-ink">More</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-white text-ink-muted"><X className="h-5 w-5" /></button>
        </div>

        {groups.filter(([, list]) => list.length).map(([title, list]) => (
          <section key={title} className="mt-4">
            <p className="mb-2.5 px-1 text-[13px] font-bold text-ink-muted">{title}</p>
            <div className="grid grid-cols-3 gap-2.5">
              {list.map((i) => {
                const st = status[i.to];
                return (
                  <Link key={i.to} to={i.to} className="flex min-h-[92px] min-w-0 flex-col items-center justify-center gap-1 rounded-[18px] bg-white px-1.5 py-3 text-center active:bg-navy-50">
                    <i.icon className="h-6 w-6 shrink-0 text-navy-900" aria-hidden />
                    <b className="mt-1 w-full min-w-0 text-[13.5px] font-bold leading-tight text-ink [overflow-wrap:anywhere] min-[380px]:text-[14.5px]">{i.label}</b>
                    <span className={cn('w-full truncate text-xs', st?.warn ? 'font-semibold text-amber-700' : 'text-ink-muted')}>{st?.text ?? SUB[i.to] ?? ''}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        <Link to={isOwner ? '/app/profile' : '/me/profile'} className="mt-4 flex items-center gap-3 rounded-[18px] bg-white px-4 py-3.5 active:bg-navy-50">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-navy-900 text-sm font-bold text-white">{initials}</span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-[15px] text-ink">{name}</b>
            <span className="block text-[13px] text-ink-muted">Profile and settings</span>
          </span>
          <span className="text-xl text-ink-subtle">›</span>
        </Link>
        <button type="button" onClick={onFeedback} className="mt-2.5 flex w-full items-center gap-3 rounded-[18px] bg-white px-4 py-3.5 text-left active:bg-navy-50">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-navy-100 text-navy-900"><MessageSquare className="h-5 w-5" aria-hidden /></span>
          <b className="flex-1 text-[15px] text-ink">Send feedback</b>
          <span className="text-xl text-ink-subtle">›</span>
        </button>
        <div className="mt-3">
          <SwitchView />
        </div>
      </div>
    </div>
  );
}

/** Live status lines for a few tiles. */
function useStatus(isOwner: boolean): Record<string, { text: string; warn?: boolean }> {
  const { userId } = useCompanyContext();
  const { me } = useMyManager();
  const summary = useMyHoursSummary();
  const submitted = useTimesheets(['submitted']);
  const vehicles = useVehicles();
  const services = useVehicleServices();
  const issues = useVehicleIssues();
  const out: Record<string, { text: string; warn?: boolean }> = {};
  if (isOwner) {
    const n = submitted.data?.length ?? 0;
    if (n) out['/app/timesheets'] = { text: `${n} to approve`, warn: true };
    const due = (vehicles.data ?? []).reduce((s, v) => s + vehicleFlags(v, services.data ?? [], issues.data ?? []).length, 0);
    if (due) out['/app/vehicles'] = { text: `${due} due`, warn: true };
  } else {
    if (summary.data) out['/me/time-entries'] = { text: `${formatDuration(summary.data.weekMinutes)} week` };
    const wait = (submitted.data ?? []).filter((t) => me?.people.includes(t.employee_id)).length;
    if (wait) out['/me/crew/hours'] = { text: `${wait} to approve`, warn: true };
    const van = (vehicles.data ?? []).find((v) => v.driver_id === userId);
    const f = van ? vehicleFlags(van, services.data ?? [])[0] : undefined;
    if (f) out['/me/vehicle'] = { text: f.text.replace(/^Oil change/, 'Oil'), warn: true };
  }
  return out;
}
