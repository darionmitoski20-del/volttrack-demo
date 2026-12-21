import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { TopHeader } from './TopHeader';
import { MobileNav } from './MobileNav';
import { ChatWatcher } from './ChatWatcher';
import { ToastProvider } from '@/components/ui/Toast';

/** Each new page opens at the top (not halfway down where the last long page was scrolled). */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

export function AppShell() {
  return (
    <ToastProvider>
      <ScrollToTop />
      <div className="flex min-h-screen bg-navy-50">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopHeader />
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
