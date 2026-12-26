import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase, errorMessage } from '@/lib/supabase';
import { useAuth } from '@/features/auth/AuthProvider';
import { clientRpc, saveLink, type ClientLink } from '@/features/clients/api';
import { Button } from '@/components/ui/Button';
import { FormField, Input } from '@/components/ui/form';
import { Spinner } from '@/components/ui/Spinner';
import { AuthLayout } from './AuthLayout';

/** A company's own link: /c/<token>. The owner's link opens the owner side, the crew's link the employee side. */
export function ClientEntry() {
  const { token = '' } = useParams();
  const { session, access, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [link, setLink] = useState<ClientLink | null | undefined>(undefined);
  const [name, setName] = useState('');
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

  const enter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError('Please enter your name.'); return; }
    setError(null);
    setBusy(true);
    try {
      if (!session?.user.is_anonymous) {
        if (session) await supabase.auth.signOut();
        const res = await supabase.auth.signInAnonymously();
        if (res.error) throw res.error;
      }
      await clientRpc('client_join', { p_token: token, p_name: name });
      saveLink(token);
      await refresh();
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Could not open the app.'));
      setBusy(false);
    }
  };

  const publicDemo = () => { saveLink(null); void supabase.auth.signOut().then(() => navigate('/signin', { replace: true })); };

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
  return (
    <AuthLayout
      title={link.company}
      subtitle={link.role === 'owner' ? 'You are opening the owner side.' : 'You are joining the crew.'}
      footer={link.demo && <button type="button" onClick={publicDemo} className="font-medium text-navy-900 underline">Go to the main demo</button>}
    >
      <form onSubmit={enter} className="space-y-4" noValidate>
        <FormField label="Your name" htmlFor="client-name" error={error ?? undefined} required>
          <Input id="client-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} invalid={!!error} maxLength={80} />
        </FormField>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>Open VoltTracking</Button>
      </form>
    </AuthLayout>
  );
}
