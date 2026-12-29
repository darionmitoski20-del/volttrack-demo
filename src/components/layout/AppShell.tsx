import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';
import { MobileNav } from './MobileNav';
import { ChatWatcher } from './ChatWatcher';
import { useAuth } from '@/features/auth/AuthProvider';
import { loadAccess } from '@/features/clients/api';
import { AccessBanner } from '@/features/clients/LockedScreen';
import { DemoBar } from '@/components/DemoBar';
import { SetupBar } from '@/components/SetupBar';
import { ToastProvider } from '@/components/ui/Toast';

/** Each new page opens at the top (not halfway down where the last long page was scrolled). */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

/** A client company can be turned off while its app is open: ask once a minute and when the phone wakes up. */
function useAccessCheck() {
  const { access, refresh } = useAuth();
  const client = !!access;
  useEffect(() => {
    if (!client) return;
    const ask = async () => {
      if (document.visibilityState !== 'visible') return;
      const now = await loadAccess();
      if (now?.locked) await refresh();
    };
    const t = setInterval(() => void ask(), 60_000);
    const seen = () => void ask();
    document.addEventListener('visibilitychange', seen);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); };
  }, [client, refresh]);
  return access;
}

export function AppShell() {
  const access = useAccessCheck();
  return (
    <ToastProvider>
      <ScrollToTop />
      <div className="flex min-h-screen bg-navy-50">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader />
          <DemoBar />
          {access && <AccessBanner access={access} />}
          <SetupBar />
          <main className="flex-1 px-4 pb-10 pt-5 lg:px-6 lg:py-6">
            <div className="mx-auto w-full max-w-6xl">
              <Outlet />
            </div>
          </main>
          <MobileNav />
        </div>
      </div>
      <ChatWatcher />
    </ToastProvider>
  );
}
