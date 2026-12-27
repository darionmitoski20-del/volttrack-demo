import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, errorMessage } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import { callLogin, clientRpc, saveLink, type ClientLink } from '@/features/clients/api';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/form';
import { Spinner } from '@/components/ui/Spinner';
import { AuthLayout } from './AuthLayout';

/**
 * A company's own link: /c/<token>. The owner's link opens the owner side, the crew's link the employee side.
 * Sample companies of the demo ask only for a name. Real ones: name, then a 4-digit PIN, so it is the same person
 * on every phone.
 */
export function ClientEntry() {
  const { token = '' } = useParams();
  const { session, access, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [link, setLink] = useState<ClientLink | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [person, setPerson] = useState<{ known: boolean; pin: boolean } | null>(null);  // after the name was checked
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let on = true;
    clientRpc<ClientLink | null>('client_link', { p_token: token })
      .then((l) => { if (on) setLink(l); })
      .catch((e) => { if (on) { setLink(null); setError(errorMessage(e)); } });
    return () => { on = false; };
  }, [token]);

  // Already inside with this link on this phone: go straight in.
  useEffect(() => {
    if (!busy && link && access && access.company === link.company && access.role === link.role) {
      saveLink(token);
      navigate('/', { replace: true });
    }
  }, [busy, link, access, token, navigate]);

  const enterSample = async () => {
    if (!session?.user.is_anonymous) {
      if (session) await supabase.auth.signOut();
      const res = await supabase.auth.signInAnonymously();
      if (res.error) throw res.error;
    }
    await clientRpc('client_join', { p_token: token, p_name: name });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Please enter your name.'); return; }
    if (person && !/^\d{4}$/.test(pin)) { setError('The PIN has 4 digits.'); return; }
    setError(null);
    setBusy(true);
    try {
      if (link!.demo) await enterSample();
      else if (!person) {
        setPerson(await callLogin<{ known: boolean; pin: boolean }>({ action: 'find', token, name }));
        setBusy(false);
        return;
      } else {
        const { token_hash } = await callLogin<{ token_hash: string }>({ action: person.known ? 'enter' : 'join', token, name, pin, email });
        if (session) await supabase.auth.signOut({ scope: 'local' });
        const { error: e2 } = await supabase.auth.verifyOtp({ token_hash, type: 'magiclink' });
        if (e2) throw e2;
      }
      saveLink(token);
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not open the app.'));
      setPin('');
      setBusy(false);
    }
  };

  const publicDemo = () => { saveLink(null); void supabase.auth.signOut().then(() => navigate('/signin', { replace: true })); };
  const back = () => { setPerson(null); setPin(''); setError(null); };

  if (link === undefined || loading) {
    return <AuthLayout title="Opening…"><div className="flex justify-center py-8"><Spinner className="h-7 w-7 text-volt-500" /></div></AuthLayout>;
  }
  if (!link) {
    return (
      <AuthLayout title="This link does not work">
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-3 text-sm text-red-700">{error ?? 'Check that you copied the whole link, or ask your company for a new one.'}</p>
      </AuthLayout>
    );
  }
  const newPin = !!person && !person.pin;
  return (
    <AuthLayout
      title={link.company}
      subtitle={person ? undefined : link.role === 'owner' ? 'You are opening the owner side.' : 'You are joining the crew.'}
      footer={link.demo && <button type="button" onClick={publicDemo} className="font-medium text-navy-900 underline">Go to the main demo</button>}
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        {!person ? (
          <FormField label="Your name" htmlFor="client-name" error={error ?? undefined} required>
            <Input id="client-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} invalid={!!error} maxLength={80} />
          </FormField>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-base font-medium text-ink">{person.known ? `Welcome back, ${name.trim()}` : name.trim()}</p>
              <button type="button" onClick={back} className="shrink-0 rounded-lg px-2 py-2 text-sm font-medium text-ink underline">Not you?</button>
            </div>
            <FormField label={newPin ? 'Choose a 4-digit PIN' : 'Your PIN'} htmlFor="client-pin" error={error ?? undefined} hint={newPin ? 'You need it when you open the app on another phone.' : undefined} required>
              <Input id="client-pin" type="password" inputMode="numeric" autoComplete={newPin ? 'new-password' : 'current-password'} maxLength={4} autoFocus value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(null); }} invalid={!!error} className="text-xl tracking-[0.5em]" />
            </FormField>
            {!person.known && link.role === 'employee' && (
              <FormField label="Email (optional)" htmlFor="client-email" hint="For reminders to submit your hours.">
                <Input id="client-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </FormField>
            )}
          </>
        )}
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>{link.demo || person ? 'Open VoltTracking' : 'Next'}</Button>
        {person?.pin && <p className="text-center text-sm text-ink-muted">{link.role === 'owner' ? 'Forgot your PIN? Write to contact@volttracking.app.' : 'Forgot your PIN? Your boss can reset it.'}</p>}
      </form>
    </AuthLayout>
  );
}
