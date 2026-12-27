import { useEffect, useRef, useState } from 'react';
import { CreditCard, Download, Lock, Mail } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { errorMessage } from '@/lib/supabase';
import { downloadCsv, toCsv } from '@/lib/csv';
import { Logo } from '@/components/layout/Logo';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { CONTACT_EMAIL, clientRpc, confirmPayment, day, daysLeft, daysText, payNow, saveLink, usd, type ClientAccess, type ClientExport } from './api';

const OWNER_TEXT = {
  trial: { title: 'Your free trial has ended', text: 'Thanks for trying VoltTracking. Contact us or pay to keep going. Your crew can work again right away.' },
  payment: { title: 'Your plan needs a payment', text: 'The last monthly payment did not come through. Pay now and your crew can work again right away.' },
  off: { title: 'VoltTracking is turned off', text: 'Contact us to turn it back on for your company.' },
} as const;

/** The owner came back from Stripe's page: save the payment and open the app. */
function usePaymentReturn(onError: (m: string) => void) {
  const { refresh } = useAuth();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    confirmPayment().then((paid) => { if (paid) void refresh(); }).catch((e) => onError(errorMessage(e, 'Your payment is on its way. This page opens by itself in a minute.')));
  }, [refresh, onError]);
}

/** Shown instead of the whole app while the company is turned off. */
export function LockedScreen({ access }: { access: ClientAccess }) {
  const { refresh, signOut } = useAuth();
  const [busy, setBusy] = useState<'pay' | 'save' | 'check' | 'demo' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const owner = access.role === 'owner';

  usePaymentReturn(setError);

  // Opens by itself when the administrator turns it on.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 20_000);
    const seen = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', seen);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', seen); };
  }, [refresh]);

  const run = async (what: 'pay' | 'save' | 'check' | 'demo', job: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try { await job(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(null); }
  };
  const pay = () => run('pay', async () => { if (await payNow(access)) await refresh(); });
  const save = () => run('save', async () => {
    const d = await clientRpc<ClientExport>('client_export');
    const name = d.company.replace(/[^\w]+/g, '-').toLowerCase();
    for (const [part, rows] of [['hours', d.hours], ['materials', d.materials]] as const) {
      const heads = part === 'hours' ? ['Employee', 'Job site', 'Date', 'In', 'Out', 'Break minutes', 'Hours', 'Note'] : ['Date', 'Job site', 'Material', 'Category', 'Quantity', 'Unit', 'Price each', 'Added by'];
      downloadCsv(`${name}-${part}.csv`, toCsv(heads, rows.map((r) => heads.map((h) => r[h] ?? ''))));
      await new Promise((r) => setTimeout(r, 400)); // browsers drop the second of two downloads at once
    }
    setSaved(true);
  });

  const words = OWNER_TEXT[access.reason ?? 'off'];
  const mail = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Turn on VoltTracking for ${access.company}`)}`;

  return (
    <div className="flex min-h-screen flex-col bg-navy-900 px-5 py-6">
      <Logo />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
        <div className="rounded-2xl bg-white p-6 shadow-pop sm:p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-100"><Lock className="h-6 w-6 text-navy-800" aria-hidden /></span>
          <p className="mt-5 text-sm text-ink-muted">{access.company}</p>
          <h1 className="mt-1 text-2xl font-semibold leading-tight text-ink">{owner ? words.title : 'VoltTracking is turned off'}</h1>
          <p className="mt-3 text-base leading-relaxed text-ink-muted">
            {owner ? words.text : 'Please talk to your boss to turn it back on. The hours you already entered are saved.'}
          </p>
          {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="mt-6 space-y-3">
            {owner ? (
              <>
                <Button variant="primary" size="lg" fullWidth loading={busy === 'pay'} disabled={!!busy} onClick={pay} icon={<CreditCard className="h-5 w-5" aria-hidden />}>
                  Pay now: {usd(access.amount ?? 0)}
                </Button>
                {!!access.full_price && access.amount !== access.full_price && (
                  <p className="text-center text-sm text-ink-muted">For this month. After that {usd(access.full_price)} a month.</p>
                )}
                {access.demo && <p className="text-center text-sm text-ink-muted">Demo: no card is asked for and nothing is charged.</p>}
                <a href={mail} className="flex h-14 w-full items-center justify-center gap-2.5 rounded-xl border border-navy-100 bg-white px-4 text-base text-ink hover:bg-navy-50">
                  <Mail className="h-5 w-5" aria-hidden /> Email us
                </a>
                <p className="select-all text-center text-sm text-ink-muted">{CONTACT_EMAIL}</p>
              </>
            ) : (
              <Button variant="primary" size="lg" fullWidth loading={busy === 'check'} disabled={!!busy} onClick={() => run('check', refresh)}>Check again</Button>
            )}
          </div>
          {owner && (
            <div className="mt-6 border-t border-navy-100 pt-5">
              <p className="text-sm text-ink-muted">Nothing is deleted. You can also take your hours and materials with you.</p>
              <Button variant="secondary" fullWidth className="mt-3" loading={busy === 'save'} disabled={!!busy} onClick={save} icon={<Download className="h-4 w-4" aria-hidden />}>
                {saved ? 'Saved. Download again' : 'Download my data'}
              </Button>
            </div>
          )}
        </div>
        {/* sample companies only: without this a visitor could never get back to the public demo */}
        {access.demo && (
          <button type="button" disabled={!!busy} onClick={() => void run('demo', async () => { saveLink(null); await signOut(); window.location.assign('/signin'); })} className="mx-auto mt-5 rounded-xl px-4 py-3 text-base font-medium text-white underline underline-offset-4 hover:text-volt-400 disabled:opacity-60">
            {busy === 'demo' ? 'Opening…' : 'Open the public demo'}
          </button>
        )}
      </main>
    </div>
  );
}

/** One line over every page for the owner: how many days of the trial are left, or that a payment is late. */
export function AccessBanner({ access }: { access: ClientAccess }) {
  const { refresh } = useAuth();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  usePaymentReturn(setError);
  if (access.role !== 'owner' || !access.ends_at || access.locked || access.status === 'paid') return null;

  const late = access.status === 'expired';
  const left = Math.max(1, daysLeft(access.ends_at));
  const soon = late || left <= 3;
  const first = access.amount ?? 0;
  const full = access.full_price ?? first;
  const planName = access.plan ? access.plan[0]!.toUpperCase() + access.plan.slice(1) : 'Your';
  const pay = async () => {
    setBusy(true);
    setError(null);
    try { if (await payNow(access)) { setAsk(false); await refresh(); } } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className={`flex items-center justify-between gap-3 px-4 py-2 text-sm lg:px-6 ${late ? 'bg-orange-100 text-orange-900' : soon ? 'bg-amber-100 text-amber-900' : 'bg-navy-100 text-navy-800'}`}>
      <p className="min-w-0">
        {late
          ? <><b>{access.reason === 'payment' ? 'Your payment is late.' : 'Your free trial has ended.'}</b> The app turns off on {day(access.locks_at)}.</>
          : <><b>{left === 1 ? 'Last day' : `${daysText(left)} left`}</b> {left === 1 ? 'of' : 'in'} your free trial.<span className="hidden sm:inline"> It ends {day(access.ends_at)}. Upgrade to keep access.</span></>}
      </p>
      <Button size="sm" variant={soon ? 'primary' : 'secondary'} className="h-10 shrink-0 lg:h-9" onClick={() => { setError(null); setAsk(true); }}>{late ? 'Pay now' : 'Upgrade'}</Button>
      <ConfirmDialog
        open={ask}
        title={late ? 'Pay for VoltTracking' : 'Keep VoltTracking'}
        message={
          <div className="space-y-3">
            <p><b className="text-ink">{planName} plan: {usd(first)} for {late && access.reason === 'payment' ? 'this month' : 'the first month'}.</b>{first !== full && <> After that {usd(full)} a month.</>}</p>
            <p>Your job sites, hours and plans stay as they are. You can cancel anytime.</p>
            {access.demo && <p>Demo: no card is asked for and nothing is charged.</p>}
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{error}</p>}
          </div>
        }
        confirmLabel={`Pay ${usd(first)}${access.demo ? ' (demo)' : ''}`}
        cancelLabel="Not now"
        tone="primary"
        loading={busy}
        onCancel={() => setAsk(false)}
        onConfirm={() => void pay()}
      />
    </div>
  );
}
