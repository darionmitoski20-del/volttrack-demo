import { useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Briefcase, HardHat, UsersRound } from 'lucide-react';
import { homeOf, useAuth, type DemoRole } from '@/features/auth/AuthProvider';
import { BadEmail, betterEmail, cleanEmail, saveEmail, savedEmail, validEmail } from '@/features/auth/demoEmail';
import { errorMessage } from '@/lib/supabase';
import { track } from '@/lib/track';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/form';
import { savedLink } from '@/features/clients/api';
import { AuthLayout } from './AuthLayout';

type Who = DemoRole;

/** The door of the public demo: first the email, then Owner, Manager or Employee. Client companies have their own link (/c/...). */
export function SignIn() {
  // Asked once on this device. "Change" brings the first step back.
  const [email, setEmail] = useState(savedEmail);
  const [refused, setRefused] = useState<string | null>(null);
  // Coming from the pricing page with a package picked: the owner goes straight to Plan & billing.
  const [params] = useSearchParams();
  const plan = params.get('plan');

  const link = savedLink();
  if (link) return <Navigate to={`/c/${link}`} replace />;  // this phone belongs to a client company

  const back = (message: string | null) => { saveEmail(null); setRefused(message); setEmail(null); };
  return (
    <AuthLayout title="Open the live demo" subtitle={!email ? 'Enter your email to start.' : plan ? 'Enter as Owner to start your plan.' : 'Choose how you want to enter.'}>
      {email
        ? <PickSide email={email} plan={plan} change={back} />
        : <GiveEmail refused={refused} done={(v) => { saveEmail(v); setRefused(null); setEmail(v); }} />}
    </AuthLayout>
  );
}

function GiveEmail({ refused, done }: { refused: string | null; done: (email: string) => void }) {
  const { startDemo } = useAuth();
  const [value, setValue] = useState('');
  const [wrong, setWrong] = useState(refused);
  const [better, setBetter] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const refuse = (message: string) => { setWrong(message); field.current?.focus(); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = cleanEmail(value);
    if (!validEmail(email)) { refuse(email ? 'Check the email. It should look like mike@company.com' : 'Enter your email.'); return; }
    // A likely typo is asked about once. The same tap again takes the address as it is.
    const fix = betterEmail(email);
    if (fix && better !== fix) { setBetter(fix); return; }
    setBusy(true);
    try {
      await startDemo(email);
      track('demo_email');
      done(email);
    } catch (err) {
      if (err instanceof BadEmail) { setBusy(false); refuse(err.message); }
      else done(email);   // not saved now: it is sent again when he picks a side
    }
  };

  return (
    <form className="space-y-3" noValidate onSubmit={submit}>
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
          value={value}
          onChange={(e) => { setValue(e.target.value); setWrong(null); setBetter(null); }}
        />
        {better && (
          <p role="status" className="pt-1 text-sm text-ink">
            Did you mean{' '}
            <button type="button" className="break-all py-1 font-medium underline underline-offset-4" onClick={() => { setValue(better); setBetter(null); }}>{better}</button>? If yours is right, tap Continue again.
          </p>
        )}
      </FormField>
      <Button type="submit" variant="primary" fullWidth size="lg" loading={busy}>Continue</Button>
      <p className="pt-1 text-sm text-ink-muted">
        We will also email you about VoltTracking. You can unsubscribe at any time.{' '}
        <a href="https://volttracking.app/privacy.html" target="_blank" rel="noreferrer" className="underline underline-offset-4">Privacy</a>
      </p>
    </form>
  );
}

function PickSide({ email, plan, change }: { email: string; plan: string | null; change: (message: string | null) => void }) {
  const { enterDemo } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Who | null>(null);

  const enter = async (who: Who) => {
    setError(null);
    setBusy(who);
    try {
      await enterDemo(who, email);
      track('entered_demo', 'role', who);
      if (plan && who === 'owner') navigate(`/app/settings?plan=${encodeURIComponent(plan)}#billing`, { replace: true });
      else navigate(homeOf(who), { replace: true });
    } catch (err) {
      setBusy(null);
      if (err instanceof BadEmail) change(err.message);
      else setError(errorMessage(err, 'Could not open the demo. Try again.'));
    }
  };

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <Button type="button" autoFocus variant="primary" fullWidth size="lg" loading={busy === 'owner'} disabled={busy !== null} onClick={() => enter('owner')}>
        <Briefcase className="mr-2 h-5 w-5" aria-hidden /> Owner
      </Button>
      <Button type="button" variant="secondary" fullWidth size="lg" loading={busy === 'manager'} disabled={busy !== null} onClick={() => enter('manager')}>
        <UsersRound className="mr-2 h-5 w-5" aria-hidden /> Manager
      </Button>
      <Button type="button" variant="secondary" fullWidth size="lg" loading={busy === 'employee'} disabled={busy !== null} onClick={() => enter('employee')}>
        <HardHat className="mr-2 h-5 w-5" aria-hidden /> Employee
      </Button>
      <p className="pt-1 text-sm text-ink-muted">This is a demo with made-up data. Change or delete anything, only you see it.</p>
      <p className="text-sm text-ink-muted">
        <span className="break-all">{email}</span>{' '}
        <button type="button" disabled={busy !== null} className="py-1 font-medium text-ink underline underline-offset-4" onClick={() => change(null)}>Change</button>
      </p>
    </div>
  );
}
