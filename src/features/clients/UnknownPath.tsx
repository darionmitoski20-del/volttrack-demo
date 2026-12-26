import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { FullPageSpinner } from '@/components/ui/Spinner';

const Desk = lazy(() => import('./AdminPage'));

// SHA-256 of the one extra path. This code is public, so the path itself is not written here.
// It only keeps the page out of sight; what protects the data is the Google sign-in checked by the database.
const DESK = 'ae093c1f435241189d64c865796e9d4cb705f2058012c22fded409447d6a5494';

/** Every path the app does not know goes home, except that one. */
export function UnknownPath() {
  const { pathname } = useLocation();
  const [desk, setDesk] = useState<boolean | null>(null);
  useEffect(() => {
    let on = true;
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(pathname.replace(/\/+$/, '')))
      .then((b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('') === DESK)
      .catch(() => false)
      .then((is) => { if (on) setDesk(is); });
    return () => { on = false; };
  }, [pathname]);
  if (desk === null) return <FullPageSpinner />;
  if (!desk) return <Navigate to="/" replace />;
  return <Suspense fallback={<FullPageSpinner />}><Desk /></Suspense>;
}
