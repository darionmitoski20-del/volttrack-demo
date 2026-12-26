import { useState } from 'react';
import { BellRing, Check, Share, SquarePlus, X } from 'lucide-react';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { errorMessage } from '@/lib/supabase';

const HIDE_KEY = 'vt-alerts-hidden';

/**
 * Turn alerts on for this phone or computer.
 * card = on the crew's home page, goes away once it is on or closed. row = in settings, always there.
 */
export function PhoneAlerts({ variant = 'card', text }: { variant?: 'card' | 'row'; text: string }) {
  const push = usePushNotifications();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } });
  const s = push.state;

  if (s === 'loading') return null;
  if (variant === 'card' && (hidden || s === 'on' || s === 'blocked' || s === 'unsupported')) return null;

  const act = (fn: () => Promise<void>) => async () => {
    setErr(null); setBusy(true);
    try { await fn(); } catch (e) { setErr(errorMessage(e, 'Could not change alerts. Please try again.')); } finally { setBusy(false); }
  };

  return (
    <div className={variant === 'card' ? 'relative rounded-2xl border border-volt-500/50 bg-volt-400/10 p-4 sm:pr-14' : 'rounded-xl bg-navy-50 p-3'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-volt-500 text-navy-900"><BellRing className="h-[18px] w-[18px]" /></span>
        <div className={`min-w-[180px] flex-1 ${variant === 'card' ? 'pr-7 sm:pr-0' : ''}`}>
          <p className="text-sm font-semibold text-ink">{s === 'on' ? 'Alerts are on for this device' : 'Get alerts on this phone'}</p>
          <p className="text-xs text-ink-muted">
            {s === 'blocked' ? 'Alerts are blocked. Allow notifications for this site in your browser settings, then open the app again.'
              : s === 'unsupported' ? 'This browser cannot show alerts. Use Chrome, Edge or Safari.' : text}
          </p>
        </div>
        {s === 'off' && (
          <button type="button" disabled={busy} onClick={act(push.subscribe)} className="h-11 w-full rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60 sm:h-10 sm:w-auto">
            {busy ? 'Turning on…' : 'Turn on alerts'}
          </button>
        )}
        {s === 'on' && (
          <button type="button" disabled={busy} onClick={act(push.unsubscribe)} className="flex h-10 items-center gap-1.5 rounded-lg border border-navy-200 bg-white px-3 text-sm font-semibold text-ink hover:bg-navy-50 disabled:opacity-60">
            <Check className="h-4 w-4 text-emerald-600" /> On · turn off
          </button>
        )}
      </div>
      {s === 'install' && (
        <ol className="mt-3 space-y-2 text-sm text-ink">
          <li className="flex items-center gap-2"><b>1.</b> Tap <Share className="h-4 w-4 text-blue-600" aria-hidden /> <b>Share</b> in Safari</li>
          <li className="flex items-center gap-2"><b>2.</b> Choose <SquarePlus className="h-4 w-4" aria-hidden /> <b>Add to Home Screen</b></li>
          <li className="flex items-center gap-2"><b>3.</b> Open the app from your Home Screen</li>
        </ol>
      )}
      {err && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{err}</p>}
      {variant === 'card' && (
        <button type="button" aria-label="Hide" onClick={() => { setHidden(true); try { localStorage.setItem(HIDE_KEY, '1'); } catch { /* storage off: fine */ } }}
          className="absolute right-1.5 top-1.5 grid h-9 w-9 place-items-center rounded-lg text-ink-subtle hover:bg-black/5 sm:right-3 sm:top-4">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
