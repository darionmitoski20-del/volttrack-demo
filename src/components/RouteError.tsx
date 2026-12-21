import { useRouteError } from 'react-router-dom';
import { supabase } from '@/lib/supabase';

/** Shown instead of a white screen when a page crashes. */
export function RouteError() {
  const err = useRouteError() as { message?: string; statusText?: string } | undefined;
  const msg = err?.message ?? err?.statusText ?? String(err ?? '');
  const stale = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(msg);
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#f6f7fb] p-6">
      <div className="w-full max-w-sm rounded-[22px] bg-white p-6 text-center shadow-card">
        <h1 className="text-xl font-extrabold text-ink">{stale ? 'A new version is ready' : 'Something went wrong'}</h1>
        <p className="mt-2 text-sm text-ink-muted">{stale ? 'Tap Reload to get the latest VoltTracking.' : 'Tap Reload. If it keeps happening, start over.'}</p>
        {!stale && msg && <p className="mt-3 break-words rounded-lg bg-navy-50 px-3 py-2 text-left text-xs text-ink-muted">{msg.slice(0, 300)}</p>}
        <button type="button" onClick={() => window.location.reload()} className="mt-5 h-12 w-full rounded-2xl bg-volt-500 font-bold text-navy-900">Reload</button>
        <button type="button" onClick={async () => { await supabase.auth.signOut().catch(() => {}); try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignore */ } window.location.href = `${import.meta.env.BASE_URL}signin`; }}
          className="mt-2 h-12 w-full rounded-2xl bg-navy-50 font-semibold text-ink">Start over</button>
      </div>
    </div>
  );
}
