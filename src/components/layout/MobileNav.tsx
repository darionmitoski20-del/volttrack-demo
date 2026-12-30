import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, CalendarDays, Clock, LayoutGrid, MapPin, Menu, Users, UsersRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { mobileNavFor } from './nav';
import { useMyManager } from '@/hooks/useManagers';
import { MoreSheet } from './MoreSheet';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { ChatBadge } from '@/components/chat/ChatBadge';
import { AddHoursModal } from '@/components/forms/AddHoursModal';

type Tab = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; end?: boolean; badge?: boolean };

const OWNER_TABS: Tab[] = [
  { to: '/app', label: 'Dashboard', icon: LayoutGrid, end: true },
  { to: '/app/schedule', label: 'Schedule', icon: CalendarDays },
  { to: '/app/employees', label: 'Crew', icon: Users },
  { to: '/app/reports', label: 'Reports', icon: BarChart3 },
];
const EMPLOYEE_TABS: Tab[] = [
  { to: '/me', label: 'Home', icon: LayoutGrid, end: true },
  { to: '/me/time-entries', label: 'My hours', icon: Clock },
  { to: '/me/schedule', label: 'Schedule', icon: CalendarDays },
  { to: '/me/job-sites', label: 'Job sites', icon: MapPin },
];

// a manager opens his crew more often than the list of job sites, which moves to More
const MANAGER_TABS: Tab[] = [...EMPLOYEE_TABS.slice(0, 3), { to: '/me/crew', label: 'My crew', icon: UsersRound }];

/** Phone bottom bar: 4–5 big targets, everything else under "More". */
export function MobileNav() {
  const { role } = useAuth();
  const isEmployee = role === 'employee';
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const { me } = useMyManager();
  const tabs = !isEmployee ? OWNER_TABS : me ? MANAGER_TABS : EMPLOYEE_TABS;
  const items = mobileNavFor(role ?? 'employee', { bidsEnabled, benderEnabled, managerPerms: me?.perms });
  const [showAddHours, setShowAddHours] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMoreOpen(false), [pathname]);

  const inBar = new Set(tabs.map((t) => t.to));
  const rest = items.filter((i) => !inBar.has(i.to));
  if (isEmployee && !rest.some((i) => i.to === '/me/profile')) rest.push({ to: '/me/profile', label: 'Profile', icon: Users });
  if (!isEmployee && !rest.some((i) => i.to === '/app/profile')) rest.push({ to: '/app/profile', label: 'Profile', icon: Users });
  const inTab = tabs.some((t) => !t.end && pathname.startsWith(`${t.to}/`));   // a page inside My crew keeps its tab lit
  const moreActive = !inTab && rest.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));

  return (
    <>
      {/* keeps the end of the page clear of the bar (64px + 1px border) */}
      <div aria-hidden className="shrink-0 lg:hidden" style={{ height: 'calc(65px + env(safe-area-inset-bottom))' }} />
      {/* fixed, not sticky: on iPhone a sticky bar moves with the page when it bounces past the end,
          and slides over the page's own fixed buttons (Schedule, Storage) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#eceef3] bg-white lg:hidden"
        aria-label="Primary"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid h-[64px] grid-cols-5 items-start pt-1.5">
          {tabs.map((t) => <BottomLink key={t.to} tab={t} />)}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn('mx-auto flex w-[62px] flex-col items-center gap-0.5 rounded-xl py-1 text-[11px]', moreActive ? 'font-semibold text-navy-900' : 'font-medium text-[#8a93a6]')}
          >
            <Menu className="h-6 w-6" />
            More
          </button>
        </div>
      </nav>

      {moreOpen && <MoreSheet items={rest} onClose={() => setMoreOpen(false)} onFeedback={() => { setMoreOpen(false); setFeedback(true); }} />}
      {feedback && <FeedbackDialog onClose={() => setFeedback(false)} />}

      {isEmployee && (
        <AddHoursModal open={showAddHours} onClose={() => setShowAddHours(false)} />
      )}
    </>
  );
}

function BottomLink({ tab }: { tab: Tab }) {
  const Icon = tab.icon;
  return (
    <NavLink
      to={tab.to}
      end={tab.end}
      className={({ isActive }) =>
        cn('mx-auto flex w-[62px] flex-col items-center gap-0.5 rounded-xl py-1 text-[11px]', isActive ? 'font-semibold text-navy-900' : 'font-medium text-[#8a93a6]')
      }
    >
      <span className="relative">
        <Icon className="h-6 w-6" />
        {tab.badge && <ChatBadge />}
      </span>
      {tab.label}
    </NavLink>
  );
}
