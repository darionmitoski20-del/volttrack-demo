import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { savedEmail, validEmail } from '@/features/auth/demoEmail';
import { TRIAL_URL, useIsDemo } from '@/hooks/useDemo';
import { errorMessage, supabase } from '@/lib/supabase';
import { usPhone } from '@/lib/phone';
import { track } from '@/lib/track';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';

const KEY = 'volttrack-demo-call';
const asked = () => { try { return localStorage.getItem(KEY); } catch { return null; } };

/** On every page of the public demo: how to get the real thing, or a call. Client companies never see it. */
export function DemoBar() {
  const demo = useIsDemo();
  const { access } = useAuth();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(asked);   // the number he left on this device
  const show = demo && !access;
  // Chat and Ask Volt fill the screen: they leave room for the bar (h-14).
  useEffect(() => {
    if (!show) return;
    document.documentElement.style.setProperty('--bar', '56px');
    return () => { document.documentElement.style.removeProperty('--bar'); };
  }, [show]);
  if (!show) return null;
  return (
    <>
      <section aria-label="Free trial" className="sticky top-16 z-20 flex h-14 items-center justify-between gap-3 bg-navy-900 px-4 text-sm text-white lg:px-6">
        <p className="min-w-0"><b className="font-semibold">Like it?</b><span className="hidden sm:inline"> Start your 14-day free trial. No credit card.</span></p>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={() => { track('demo_call_open'); setOpen(true); }} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-navy-600 px-3 font-medium text-white hover:bg-navy-800 lg:h-9">
            <Phone className="h-4 w-4" aria-hidden /> Get a call
          </button>
          <a href={TRIAL_URL} target="_blank" rel="noopener" onClick={() => track('demo_trial_click')} className="inline-flex h-10 items-center rounded-xl bg-volt-500 px-3 font-semibold text-navy-900 hover:bg-volt-400 lg:h-9">Start free trial</a>
        </div>
      </section>
      {/* outside the bar: inside it the phone's bottom menu would cover the window */}
      {open && <CallMe sent={phone} onSent={(v) => { setPhone(v); try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* storage off: fine */ } }} onClose={() => setOpen(false)} />}
    </>
  );
}

function CallMe({ sent, onSent, onClose }: { sent: string | null; onSent: (phone: string | null) => void; onClose: () => void }) {
  const known = savedEmail();
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [wrong, setWrong] = useState<{ phone?: string; email?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const nice = usPhone(phone);
    const bad = {
      ...(nice ? {} : { phone: 'Enter a US phone number with the area code.' }),
      ...(known || validEmail(email) ? {} : { email: 'Enter your email.' }),
    };
    setWrong(bad);
    if (!nice || Object.keys(bad).length) { document.getElementById(bad.phone ? 'call-phone' : 'call-email')?.focus(); return; }
    setBusy(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await (supabase.rpc as any)('demo_call_me', { p_email: known ?? email, p_phone: nice });
    setBusy(false);
    if (res.error) { setError(errorMessage(res.error, 'Not sent. Try again.')); return; }
    track('demo_call_request');
    onSent(nice);
  };

  return (
    <Modal open onClose={onClose} title={sent ? 'We got your number' : 'Get a call from us'} className="sm:max-w-md">
      {sent ? (
        <div className="space-y-4">
          <p className="text-ink">We will call you at <b className="whitespace-nowrap">{sent}</b>. Until then, look around as much as you like.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={onClose}>Back to the demo</Button>
            <Button variant="ghost" onClick={() => onSent(null)}>Use another number</Button>
          </div>
        </div>
      ) : (
        <form className="space-y-4" noValidate onSubmit={submit}>
          <p className="text-sm text-ink-muted">Leave your number and we will call you. We can answer questions and set up the app for your company.</p>
          <FormField label="Phone" htmlFor="call-phone" error={wrong.phone}>
            <Input id="call-phone" type="tel" inputMode="tel" autoComplete="tel" autoFocus placeholder="(201) 555-0123" maxLength={30} invalid={!!wrong.phone} aria-describedby={wrong.phone ? 'call-phone-error' : undefined} value={phone} onChange={(e) => { setPhone(e.target.value); setWrong({}); }} />
          </FormField>
          {!known && (
            <FormField label="Email" htmlFor="call-email" error={wrong.email}>
              <Input id="call-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" maxLength={200} placeholder="mike@company.com" invalid={!!wrong.email} aria-describedby={wrong.email ? 'call-email-error' : undefined} value={email} onChange={(e) => { setEmail(e.target.value); setWrong({}); }} />
            </FormField>
          )}
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>Call me</Button>
          <p className="text-sm text-ink-muted">We only use the number to call you about VoltTracking. <a href="https://volttracking.app/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-4">Privacy</a></p>
        </form>
      )}
    </Modal>
  );
}
