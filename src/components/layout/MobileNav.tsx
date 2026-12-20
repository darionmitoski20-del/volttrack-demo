import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Clock, Home, MapPin, Menu, MessageSquare, Plus, Sparkles, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled, useTimeMode } from '@/hooks/useCompany';
import { mobileNavFor } from './nav';
import { MoreSheet } from './MoreSheet';
import { ChatBadge } from '@/components/chat/ChatBadge';
import { AddHoursModal } from '@/components/forms/AddHoursModal';

type Tab = { to: string; label: string; icon: React.ComponentType<{ className?: string }>; end?: boolean; badge?: boolean };

const OWNER_TABS: Tab[] = [
  { to: '/app', label: 'Home', icon: Home, end: true },
  { to: '/app/job-sites', label: 'Job sites', icon: MapPin },
  { to: '/app/employees', label: 'Crew', icon: Users },
  { to: '/app/ask', label: 'Ask Volt', icon: Sparkles },
];
const EMPLOYEE_LEFT: Tab[] = [
  { to: '/me', label: 'Home', icon: Home, end: true },
  { to: '/me/ask', label: 'Ask Volt', icon: Sparkles },
];
const EMPLOYEE_RIGHT: Tab[] = [
  { to: '/me/chat', label: 'Chat', icon: MessageSquare, badge: true },
];

/** Phone bottom bar: 4–5 big targets, everything else under "More". */
export function MobileNav() {
  const { role } = useAuth();
  const isEmployee = role === 'employee';
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const items = mobileNavFor(role ?? 'employee', { bidsEnabled, benderEnabled });
  const [showAddHours, setShowAddHours] = useState(false);
  const timeMode = useTimeMode();
  const [moreOpen, setMoreOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMoreOpen(false), [pathname]);

  const inBar = new Set((isEmployee ? [...EMPLOYEE_LEFT, ...EMPLOYEE_RIGHT] : OWNER_TABS).map((t) => t.to));
  const rest = items.filter((i) => !inBar.has(i.to));
  if (isEmployee && !rest.some((i) => i.to === '/me/profile')) rest.push({ to: '/me/profile', label: 'Profile', icon: Users });
  if (!isEmployee && !rest.some((i) => i.to === '/app/profile')) rest.push({ to: '/app/profile', label: 'Profile', icon: Users });
  const moreActive = rest.some((i) => pathname === i.to || pathname.startsWith(`${i.to}/`));

  return (
    <>
      <nav
        className="sticky bottom-0 z-30 border-t border-[#eceef3] bg-white lg:hidden"
        aria-label="Primary"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid h-[68px] grid-cols-5 items-start pt-2">
          {isEmployee ? (
            <>
              {EMPLOYEE_LEFT.map((t) => <BottomLink key={t.to} tab={t} />)}
              <div className="flex justify-center">
                {timeMode === 'manual' ? (
                  <button
                    onClick={() => setShowAddHours(true)}
                    aria-label="Add work hours"
                    className="-mt-6 grid h-[58px] w-[58px] place-items-center rounded-full bg-navy-900 text-volt-500 shadow-[0_8px_20px_rgba(15,31,58,0.3)] transition-transform active:scale-95"
                  >
                    <Plus className="h-7 w-7" strokeWidth={2.6} />
                  </button>
                ) : (
                  <Link
                    to="/me"
                    aria-label="Clock in or out"
                    className="-mt-6 grid h-[58px] w-[58px] place-items-center rounded-full bg-navy-900 text-volt-500 shadow-[0_8px_20px_rgba(15,31,58,0.3)] transition-transform active:scale-95"
                  >
                    <Clock className="h-7 w-7" strokeWidth={2.4} />
                  </Link>
                )}
              </div>
              {EMPLOYEE_RIGHT.map((t) => <BottomLink key={t.to} tab={t} />)}
            </>
          ) : (
            OWNER_TABS.map((t) => <BottomLink key={t.to} tab={t} />)
          )}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn('flex flex-col items-center gap-1 text-[11px]', moreActive ? 'font-semibold text-navy-900' : 'font-medium text-[#8a93a6]')}
          >
            <Menu className="h-6 w-6" />
            More
          </button>
        </div>
      </nav>

      {moreOpen && <MoreSheet items={rest} onClose={() => setMoreOpen(false)} />}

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
        cn('flex flex-col items-center gap-1 text-[11px]', isActive ? 'font-semibold text-navy-900' : 'font-medium text-[#8a93a6]')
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
