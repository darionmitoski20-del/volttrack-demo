import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Briefcase, HardHat } from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { errorMessage } from '@/lib/supabase';
import { track } from '@/lib/track';
import { Button } from '@/components/ui/Button';
import { savedLink } from '@/features/clients/api';
import { AuthLayout } from './AuthLayout';

type Who = 'owner' | 'employee';

export function SignIn() {
  const { enterDemo } = useAuth();
  const navigate = useNavigate();
  // Coming from the pricing page with a package picked: the owner goes straight to Plan & billing.
  const [params] = useSearchParams();
  const plan = params.get('plan');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Who | null>(null);

  const enter = async (who: Who) => {
    setError(null);
    setBusy(who);
    try {
      await enterDemo(who);
      track('entered_demo', 'role', who);
      if (plan && who === 'owner') navigate(`/app/settings?plan=${encodeURIComponent(plan)}#billing`, { replace: true });
      else navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Unable to sign in.'));
    } finally {
      setBusy(null);
    }
  };

  const link = savedLink();
  if (link) return <Navigate to={`/c/${link}`} replace />;  // this phone belongs to a client company

  return (
    <AuthLayout title="Sign in" subtitle={plan ? 'Enter as Owner to start your plan.' : 'Choose how you want to enter.'}>
      <div className="space-y-3">
        {error && (
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button
          type="button"
          variant="primary"
          fullWidth
          size="lg"
          loading={busy === 'owner'}
          disabled={busy !== null}
          onClick={() => enter('owner')}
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
        <p className="pt-1 text-center text-sm text-ink-muted">This is a demo with made-up data. Change or delete anything, only you see it.</p>
      </div>
    </AuthLayout>
  );
}
