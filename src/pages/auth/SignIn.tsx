import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Briefcase, HardHat } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { BadEmail, betterEmail, cleanEmail, saveEmail, savedEmail, validEmail } from '@/features/auth/demoEmail';
import { errorMessage } from '@/lib/supabase';
import { track } from '@/lib/track';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/form';
import { savedLink } from '@/features/clients/api';
import { AuthLayout } from './AuthLayout';

type Who = 'owner' | 'employee';

/** The door of the public demo: an email first, then one tap on Owner or Employee. Client companies have their own link (/c/...). */
export function SignIn() {
  const { enterDemo } = useAuth();
  const navigate = useNavigate();
  // Coming from the pricing page with a package picked: the owner goes straight to Plan & billing.
  const [params] = useSearchParams();
  const plan = params.get('plan');
  const [known, setKnown] = useState(savedEmail);   // asked once on this device
  const [email, setEmail] = useState(known ?? '');
  const [wrong, setWrong] = useState<string | null>(null);
  const [better, setBetter] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Who | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const refuse = (message: string) => {
    setKnown(null);
    setWrong(message);
    setTimeout(() => field.current?.focus(), 0);
  };

  const enter = async (who: Who) => {
    setError(null);
    const address = known ?? cleanEmail(email);
    if (!validEmail(address)) { refuse(address ? 'Check the email. It should look like mike@company.com' : 'Enter your email first.'); return; }
    // A likely typo is asked about once. The same tap again takes the address as it is.
    const fix = known ? null : betterEmail(address);
    if (fix && better !== fix) { setBetter(fix); return; }
    setBusy(who);
    try {
      await enterDemo(who, address);
      saveEmail(address);
      track('entered_demo', 'role', who);
      if (plan && who === 'owner') navigate(`/app/settings?plan=${encodeURIComponent(plan)}#billing`, { replace: true });
      else navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof BadEmail) { saveEmail(null); refuse(err.message); }
      else setError(errorMessage(err, 'Could not open the demo. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  const link = savedLink();
  if (link) return <Navigate to={`/c/${link}`} replace />;  // this phone belongs to a client company

  return (
    <AuthLayout
      title="Open the live demo"
      subtitle={plan ? 'Enter your email, then open it as Owner to start your plan.' : known ? 'Choose Owner or Employee.' : 'Enter your email, then choose Owner or Employee.'}
    >
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void enter('owner'); }}>
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        {known ? (
          <p className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-navy-100 px-4 py-1 text-sm text-ink">
            <span className="min-w-0 break-all py-2">{known}</span>
            <button type="button" className="py-2 font-medium underline underline-offset-4" onClick={() => { setKnown(null); saveEmail(null); setEmail(''); setTimeout(() => field.current?.focus(), 0); }}>Change</button>
          </p>
        ) : (
          <FormField label="Email" htmlFor="demo-email" error={wrong ?? undefined} className="pb-1">
            <Input
              ref={field}
              id="demo-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={200}
              placeholder="mike@company.com"
              aria-required
              invalid={!!wrong}
              aria-describedby={wrong ? 'demo-email-error' : undefined}
              value={email}
              onChange={(e) => { setEmail(e.target.value); setWrong(null); setBetter(null); }}
            />
            {better && (
              <p role="status" className="pt-1 text-sm text-ink">
                Did you mean{' '}
                <button type="button" className="break-all py-1 font-medium underline underline-offset-4" onClick={() => { setEmail(better); setBetter(null); }}>{better}</button>? If yours is right, tap again.
              </p>
            )}
          </FormField>
        )}
        <Button
          type="submit"
          variant="primary"
          fullWidth
          size="lg"
          loading={busy === 'owner'}
          disabled={busy !== null}
        >
          <Briefcase className="mr-2 h-5 w-5" aria-hidden /> Owner
        </Button>
        <Button
          type="button"
          variant="secondary"
          fullWidth
          size="lg"
          loading={busy === 'employee'}
          disabled={busy !== null}
          onClick={() => enter('employee')}
        >
          <HardHat className="mr-2 h-5 w-5" aria-hidden /> Employee
        </Button>
        <p className="pt-1 text-sm text-ink-muted">This is a demo with made-up data. Change or delete anything, only you see it.</p>
        {!known && (
          <p className="text-sm text-ink-muted">
            We will also email you about VoltTracking. You can unsubscribe at any time.{' '}
            <a href="https://volttracking.app/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-4">Privacy</a>
          </p>
        )}
      </form>
    </AuthLayout>
  );
}
