import { useEffect, useState } from 'react';
import { useNavigate, NavLink } from 'react-router-dom';
import { Building2, ChevronDown, LogOut, UserRound, Settings, Menu, X } from 'lucide-react';
import { HeaderSearch } from './HeaderSearch';
import { SwitchView } from './Sidebar';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { useBidsEnabled, useBenderEnabled } from '@/hooks/useCompany';
import { navFor } from './nav';
import { Avatar } from '@/components/ui/widgets';
import { Logo } from './Logo';
import { NotificationsBell } from './NotificationsBell';
import { ChatBadge } from '@/components/chat/ChatBadge';

export function TopHeader() {
  const { profile, membership, role, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const name = profile?.full_name ?? 'Account';
  const bidsEnabled = useBidsEnabled();
  const benderEnabled = useBenderEnabled();
  const items = navFor(role ?? 'employee', { bidsEnabled, benderEnabled });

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

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-navy-100 bg-white px-4 lg:px-6">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="-ml-1 grid h-9 w-9 place-items-center rounded-lg text-ink hover:bg-navy-50 lg:hidden"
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
                <p className="text-xs capitalize text-ink-subtle">{role} workspace</p>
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
            className="flex items-center gap-2 rounded-xl py-1 pl-1 pr-2 hover:bg-navy-100"
          >
            <Avatar name={name} url={profile?.avatar_url} id={profile?.id} size="sm" />
            <span className="hidden min-w-0 text-left lg:block">
              <span className="block max-w-36 truncate text-sm font-semibold leading-tight text-ink">{name}</span>
              <span className="block text-[11px] capitalize leading-tight text-ink-subtle">{role}</span>
            </span>
            <ChevronDown className="h-4 w-4 text-ink-subtle" />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden />
              <div className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-pop">
                <div className="flex items-center gap-3 border-b border-navy-100 px-4 py-3">
                  <Avatar name={name} url={profile?.avatar_url} id={profile?.id} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{name}</p>
                    <p className="truncate text-xs capitalize text-ink-subtle">{role}</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    navigate(role === 'owner' ? '/app/profile' : '/me/profile');
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-ink hover:bg-navy-50"
                >
                  <UserRound className="h-4 w-4 text-ink-muted" />
                  My profile
                </button>
                {role === 'owner' && (
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      navigate('/app/settings');
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-ink hover:bg-navy-50"
                  >
                    <Settings className="h-4 w-4 text-ink-muted" />
                    Company settings
                  </button>
                )}
                <button
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>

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
              <SwitchView to={role === 'owner' ? 'employee' : 'owner'} />
            </div>
          </div>
        </nav>
      </>
    )}
    </>
  );
}
