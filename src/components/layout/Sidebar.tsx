import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { useToast } from '@/components/ui/Toast';
import { useQueryClient } from '@tanstack/react-query';
import { homeOf, useAuth, type DemoRole } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { useTimesheets } from '@/hooks/useTimesheets';
import { useMyManager } from '@/hooks/useManagers';
import { navFor, type NavItem } from './nav';
import { Logo } from './Logo';
import { ChatBadge } from '@/components/chat/ChatBadge';

const OWNER_GROUPS = ['Workspace', 'Operations', 'Insights'] as const;
const EMPLOYEE_GROUPS = ['Workspace', 'My crew', 'Field tools', 'Account'] as const;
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

const VIEW_LABEL: Record<DemoRole, string> = { owner: 'Owner', manager: 'Manager', employee: 'Employee' };

/** Demo only: the same visitor goes from one side to another: owner, manager, employee. */
export function SwitchView() {
  const { enterDemo, access, role } = useAuth();
  const { me } = useMyManager();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<DemoRole | null>(null);
  if (access) return null; // a client company: switching would take the owner out of it
  const now: DemoRole = role === 'owner' ? 'owner' : me ? 'manager' : 'employee';
  const go = async (to: DemoRole) => {
    setBusy(to);
    try {
      await enterDemo(to);
      qc.removeQueries({ queryKey: ['my-manager'] });
      void qc.invalidateQueries();
      navigate(homeOf(to), { replace: true });
    } catch (e) {
      showToast('Could not switch', errorMessage(e, 'Try again.'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div role="group" aria-label="Look at the demo as">
      <p className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-medium text-navy-400"><ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />Look at the demo as</p>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-navy-900 p-1 lg:bg-navy-800">
        {(['owner', 'manager', 'employee'] as const).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={r === now}
            disabled={busy !== null || r === now}
            onClick={() => void go(r)}
            className={cn('min-h-10 rounded-lg px-1 text-xs font-semibold transition-colors', r === now ? 'bg-volt-500 text-navy-900' : 'text-white hover:bg-navy-700', busy && busy !== r && 'opacity-60')}
          >
            {busy === r ? 'Opening…' : VIEW_LABEL[r]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Sidebar() {
  const { role } = useAuth();
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const { me } = useMyManager();
  const items = navFor(role ?? 'employee', { bidsEnabled, benderEnabled, managerPerms: me?.perms });
  const isOwner = role === 'owner';
  const submitted = useTimesheets(['submitted'], { enabled: isOwner || !!me?.perms.includes('hours') }).data ?? [];
  const pending = isOwner ? submitted.length : submitted.filter((t) => me?.people.includes(t.employee_id)).length;

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-navy-900 lg:flex">
      <div className="flex h-16 items-center px-5">
        <Logo />
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Primary">
        {(isOwner ? OWNER_GROUPS : EMPLOYEE_GROUPS).map((g) => {
          let list = items.filter((i) => i.group === g);
          if (!isOwner && g !== 'My crew') list = [...list].sort((x, y) => EMP_ORDER.indexOf(x.to) - EMP_ORDER.indexOf(y.to));
          if (!list.length) return null;
          return (
            <div key={g} className="mt-4 first:mt-2">
              <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-navy-400">{g}</p>
              <div className="space-y-0.5">
                {list.map((item) => (
                  <Item key={item.to} item={item} badge={item.to === '/app/timesheets' || item.to === '/me/crew/hours' ? pending : undefined} />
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
          <SwitchView />
        </div>
      </div>
    </aside>
  );
}
