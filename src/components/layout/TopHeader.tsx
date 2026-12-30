import { useEffect, useState } from 'react';
import { useNavigate, NavLink } from 'react-router-dom';
import { Building2, ChevronDown, LogOut, MessageSquare, UserPlus, UserRound, Settings, Menu, X } from 'lucide-react';
import { HeaderSearch } from './HeaderSearch';
import { SwitchView } from './Sidebar';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { navFor } from './nav';
import { useMyManager } from '@/hooks/useManagers';
import { Avatar } from '@/components/ui/widgets';
import { Logo } from './Logo';
import { NotificationsBell } from './NotificationsBell';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { ChatBadge } from '@/components/chat/ChatBadge';

export function TopHeader() {
  const { profile, membership, role, access, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const name = profile?.full_name ?? 'Account';
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const { me } = useMyManager();
  const roleName = me ? 'manager' : role;
  const items = navFor(role ?? 'employee', { bidsEnabled, benderEnabled, managerPerms: me?.perms });

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileMenuOpen]);

  const handleSignOut = async () => {
    await signOut();
    navigate('/signin', { replace: true });
  };

  const owner = role === 'owner';
  const plan = access?.plan ?? 'pro'; // the public demo shows the Pro plan
  const sub = owner ? `${plan[0]!.toUpperCase()}${plan.slice(1)} plan` : membership?.company.name ?? 'Employee';
  const menu = [
    { label: 'My profile', icon: UserRound, run: () => navigate(owner ? '/app/profile' : '/me/profile') },
    ...(owner ? [
      { label: 'Settings', icon: Settings, run: () => navigate('/app/settings') },
      { label: 'Team access', icon: UserPlus, run: () => navigate('/app/employees') },
    ] : []),
    { label: 'Send feedback', icon: MessageSquare, run: () => setFeedback(true) },
    { label: 'Sign out', icon: LogOut, run: () => void handleSignOut() },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-navy-100 bg-white px-4 lg:px-6">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="hidden"
            aria-label="Menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="lg:hidden">
            <Logo dark />
          </span>
          {role === 'owner' ? (
            <button
              type="button"
              onClick={() => navigate('/app/settings')}
              className="hidden items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-navy-50 lg:flex"
              title="Company settings"
            >
              {membership?.company.logo_url ? (
                <img src={membership.company.logo_url} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
              ) : (
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-navy-50 text-navy-600"><Building2 className="h-4 w-4" /></span>
              )}
              <span className="max-w-48 truncate text-sm font-semibold text-ink">{membership?.company.name ?? 'VoltTracking'}</span>
              <ChevronDown className="h-4 w-4 text-ink-subtle" />
            </button>
          ) : (
            <>
              {membership?.company.logo_url && (
                <img src={membership.company.logo_url} alt="" className="hidden h-8 w-8 shrink-0 rounded-lg object-cover lg:block" />
              )}
              <div className="hidden min-w-0 lg:block">
                <p className="truncate text-sm font-semibold text-ink">{membership?.company.name ?? 'VoltTracking'}</p>
                <p className="text-xs capitalize text-ink-subtle">{roleName} workspace</p>
              </div>
            </>
          )}
        </div>

      <div className="flex items-center gap-2">
        <HeaderSearch />
        <NotificationsBell />
        <span className="mx-1 hidden h-6 w-px bg-navy-100 lg:block" />
        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="true"
            aria-expanded={menuOpen}
            className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-1 hover:bg-navy-100 min-[350px]:pr-2"
          >
            <Avatar name={name} url={profile?.avatar_url} id={profile?.id} size="sm" />
            <span className="hidden min-w-0 text-left lg:block">
              <span className="block max-w-36 truncate text-sm font-semibold leading-tight text-ink">{name}</span>
              <span className="block text-[11px] capitalize leading-tight text-ink-subtle">{roleName}</span>
            </span>
            <ChevronDown className="hidden h-4 w-4 text-ink-subtle min-[350px]:block" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden />
              <div role="menu" className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-navy-700 bg-navy-900 p-2 text-white shadow-pop">
                <div className="border-b border-navy-700 px-3 pb-3 pt-2">
                  <p className="truncate text-[15px] font-semibold">{name}</p>
                  <p className="truncate text-sm text-navy-300">{sub}</p>
                </div>
                <div className="pt-2">
                  {menu.map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      role="menuitem"
                      onClick={() => { setMenuOpen(false); m.run(); }}
                      className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] font-medium hover:bg-navy-800 focus-visible:bg-navy-800"
                    >
                      <m.icon className="h-[18px] w-[18px] text-navy-300" aria-hidden />
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>

    {feedback && <FeedbackDialog onClose={() => setFeedback(false)} />}

    {mobileMenuOpen && (
      <>
        <div
          className="fixed inset-0 top-16 z-40 bg-navy-950/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden
        />
        <nav className="fixed inset-x-0 top-16 z-40 max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-navy-100 bg-white shadow-pop lg:hidden">
          <div className="space-y-1 px-3 py-4" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-volt-500 text-navy-900'
                        : 'text-navy-700 hover:bg-navy-100',
                    )
                  }
                >
                  <div className="relative">
                    <Icon className="h-5 w-5" />
                    {item.to.endsWith('/chat') && <ChatBadge />}
                  </div>
                  {item.label}
                </NavLink>
              );
            })}
            <div className="pt-3">
              <SwitchView />
            </div>
          </div>
        </nav>
      </>
    )}
    </>
  );
}
