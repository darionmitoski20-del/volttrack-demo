import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { useTimesheets } from '@/hooks/useTimesheets';
import { navFor, type NavItem } from './nav';
import { Logo } from './Logo';
import { ChatBadge } from '@/components/chat/ChatBadge';

const OWNER_GROUPS = ['Workspace', 'Operations', 'Insights'] as const;
const EMPLOYEE_GROUPS = ['Workspace', 'Field tools', 'Account'] as const;
// Employee menu order inside Workspace, as on the design.
const EMP_ORDER = ['/me', '/me/time-entries', '/me/timesheets', '/me/schedule', '/me/calendar', '/me/job-sites', '/me/chat', '/me/materials', '/me/inspections', '/me/storage', '/me/vehicle', '/me/bender', '/me/ask', '/me/profile', '/me/stats'];

function Item({ item, badge }: { item: NavItem; badge?: number }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
          isActive ? 'bg-volt-500 font-semibold text-navy-900' : 'text-navy-200 hover:bg-navy-800 hover:text-white',
        )
      }
    >
      <span className="relative">
        <Icon className="h-4 w-4" />
        {item.to.endsWith('/chat') && <ChatBadge />}
      </span>
      <span className="flex-1">{item.label}</span>
      {!!badge && <span className="grid h-5 min-w-5 place-items-center rounded-md bg-navy-700 px-1.5 text-[11px] font-semibold text-white">{badge}</span>}
    </NavLink>
  );
}

/** Demo only: the same visitor flips between the owner and the employee side. */
export function SwitchView({ to }: { to: 'owner' | 'employee' }) {
  const { enterDemo, access } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (access) return null; // a client company: switching would take the owner out of it
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await enterDemo(to);
          navigate(to === 'owner' ? '/app' : '/me', { replace: true });
        } finally {
          setBusy(false);
        }
      }}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-navy-600 bg-navy-800 px-3 py-2.5 text-[13px] font-semibold text-volt-400 transition-colors hover:bg-navy-700 disabled:opacity-60"
    >
      <ArrowLeftRight className="h-4 w-4" />
      {busy ? 'Switching…' : to === 'owner' ? 'Owner view' : 'Employee view'}
    </button>
  );
}

export function Sidebar() {
  const { role } = useAuth();
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const items = navFor(role ?? 'employee', { bidsEnabled, benderEnabled });
  const isOwner = role === 'owner';
  const pending = useTimesheets(['submitted'], { enabled: isOwner }).data?.length ?? 0;

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-navy-900 lg:flex">
      <div className="flex h-16 items-center px-5">
        <Logo />
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Primary">
        {(isOwner ? OWNER_GROUPS : EMPLOYEE_GROUPS).map((g) => {
          let list = items.filter((i) => i.group === g);
          if (!isOwner) list = [...list].sort((x, y) => EMP_ORDER.indexOf(x.to) - EMP_ORDER.indexOf(y.to));
          if (!list.length) return null;
          return (
            <div key={g} className="mt-4 first:mt-2">
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-navy-400">{g}</p>
              <div className="space-y-0.5">
                {list.map((item) => (
                  <Item key={item.to} item={item} badge={item.to === '/app/timesheets' ? pending : undefined} />
                ))}
              </div>
            </div>
          );
        })}
      </nav>
      <div className="space-y-0.5 border-t border-navy-700 px-3 pb-3 pt-3">
        {items.filter((i) => i.group === 'bottom').map((item) => (
          <Item key={item.to} item={item} />
        ))}
        <div className={isOwner ? 'pt-2' : ''}>
          <SwitchView to={isOwner ? 'employee' : 'owner'} />
        </div>
      </div>
    </aside>
  );
}
