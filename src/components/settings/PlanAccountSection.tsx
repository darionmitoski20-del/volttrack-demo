import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Download } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { CompanyBilling } from '@/lib/database.types';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useBackups, downloadBackup } from '@/hooks/useBackups';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/form';
import { PLANS, callBilling } from './BillingCard';

type Plan = Pick<CompanyBilling, 'plan' | 'status' | 'current_period_end' | 'trial_end' | 'cancel_at_period_end'>;

const LIVE = ['active', 'trialing', 'past_due'];
const DEMO_KEY = 'vt-demo-plan-cancelled';
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The demo has no real plan: show an example one, and remember "cancelled" only in this browser tab. */
function demoPlan(): Plan {
  const now = new Date();
  let cancelled = false;
  try { cancelled = sessionStorage.getItem(DEMO_KEY) === '1'; } catch { /* storage off: fine */ }
  return { plan: 'pro', status: 'active', trial_end: null, cancel_at_period_end: cancelled, current_period_end: new Date(now.getFullYear(), now.getMonth() + 1, 15, 12).toISOString() };
}

/** Owner only: cancel the subscription and delete the account. Last card on the settings page. */
export function PlanAccountSection() {
  const { companyId } = useCompanyContext();
  const { session, signOut } = useAuth();
  const isDemo = !!session?.user.is_anonymous;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [ask, setAsk] = useState<'cancel' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const billing = useQuery({
    queryKey: ['billing', companyId, isDemo],
    queryFn: async (): Promise<Plan | null> => {
      if (isDemo) return demoPlan();
      const { data, error: e } = await supabase.from('company_billing').select('*').eq('company_id', companyId).maybeSingle();
      if (e) throw e;
      return data as CompanyBilling | null;
    },
  });
  const b = billing.data && LIVE.includes(billing.data.status) ? billing.data : null;
  const plan = b ? PLANS.find((p) => p.id === b.plan) : undefined;
  const until = b ? day(b.status === 'trialing' ? (b.trial_end ?? b.current_period_end) : b.current_period_end) : '';

  const open = (what: 'cancel' | 'delete' | null) => {
    setError(null);
    setAsk(what);
  };

  const setCancelled = async (cancel: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (isDemo) {
        try { sessionStorage.setItem(DEMO_KEY, cancel ? '1' : '0'); } catch { /* storage off: fine */ }
        qc.setQueryData<Plan | null>(['billing', companyId, true], (p) => (p ? { ...p, cancel_at_period_end: cancel } : p));
      } else {
        await callBilling({ action: cancel ? 'cancel' : 'resume', company_id: companyId });
        await qc.invalidateQueries({ queryKey: ['billing', companyId] });
      }
      setAsk(null);
    } catch (e) {
      setError(text(e));
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async () => {
    await callBilling({ action: 'delete_account', company_id: companyId, confirm: 'DELETE' });
    await signOut().catch(() => undefined);
    navigate('/signin', { replace: true });
  };

  return (
    <section id="settings-account" className="scroll-mt-4 rounded-2xl border border-navy-100 bg-white p-5 shadow-card">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
          <CreditCard className="h-5 w-5" />
        </span>
        <h2 className="text-base font-semibold text-ink">Plan and account</h2>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {billing.isLoading ? (
            <p className="text-sm text-ink-muted">Loading your plan…</p>
          ) : billing.isError ? (
            <p className="text-sm text-red-600">Could not load your plan. Reload the page to try again.</p>
          ) : b ? (
            <>
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                {plan ? `${plan.name} plan` : 'Your plan'}
                <Badge tone={b.cancel_at_period_end ? 'warning' : 'success'}>{b.cancel_at_period_end ? 'Cancelled' : b.status === 'trialing' ? 'Free trial' : b.status === 'past_due' ? 'Payment due' : 'Active'}</Badge>
              </p>
              <p role="status" className="mt-0.5 text-sm text-ink-muted">
                {b.cancel_at_period_end
                  ? `You can use everything until ${until}. You will not be charged again.`
                  : until && (b.status === 'trialing' ? `Your free trial ends ${until}.` : `Renews ${until}.`)}
              </p>
              {isDemo && <p className="mt-0.5 text-xs text-ink-subtle">Example plan. The demo never charges anyone.</p>}
            </>
          ) : (
            <p className="text-sm text-ink-muted">You have no paid plan, so there is nothing to cancel.</p>
          )}
          {error && !ask && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
        </div>
        {b && (b.cancel_at_period_end ? (
          <Button type="button" variant="secondary" className="shrink-0" loading={busy && !ask} onClick={() => setCancelled(false)}>Keep my plan</Button>
        ) : (
          <Button type="button" variant="secondary" className="shrink-0" onClick={() => open('cancel')}>Cancel subscription</Button>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-navy-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">Delete account</p>
          <p className="mt-0.5 text-sm text-ink-muted">Erases your company, crew, hours, plans and photos for good.</p>
        </div>
        <Button type="button" variant="secondary" className="shrink-0 border-red-200 text-red-600 hover:bg-red-50" onClick={() => open('delete')}>Delete account</Button>
      </div>

      <ConfirmDialog
        open={ask === 'cancel'}
        title="Cancel subscription?"
        message={
          <div className="space-y-3">
            <p>{until ? `You and your crew can use everything until ${until}. After that you are not charged again.` : 'You are not charged again.'}</p>
            <p>We do not refund the rest of a month. Your data stays, and you can change your mind before that day.</p>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{error}</p>}
          </div>
        }
        confirmLabel="Cancel subscription"
        cancelLabel="Keep my plan"
        loading={busy}
        onCancel={() => open(null)}
        onConfirm={() => void setCancelled(true)}
      />
      {ask === 'delete' && <DeleteAccountDialog isDemo={isDemo} hasPlan={!!b} onDelete={deleteAccount} onClose={() => open(null)} />}
    </section>
  );
}

function DeleteAccountDialog({ isDemo, hasPlan, onDelete, onClose }: { isDemo: boolean; hasPlan: boolean; onDelete: () => Promise<void>; onClose: () => void }) {
  const latest = useBackups().data?.[0];
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoDone, setDemoDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    if (isDemo) { setDemoDone(true); return; }
    setBusy(true);
    setError(null);
    try {
      await onDelete();
    } catch (err) {
      setError(text(err));
      setBusy(false);
    }
  };

  if (demoDone) {
    return (
      <Modal open onClose={onClose} title="This is the demo" className="max-w-md">
        <p role="status" className="text-sm text-ink-muted">Nothing was deleted. In your own account, this step erases the company and signs you out.</p>
        <div className="mt-5 flex justify-end"><Button type="button" variant="primary" onClick={onClose}>Back to settings</Button></div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="Delete account?" className="max-w-md">
      <form onSubmit={submit} className="space-y-4 text-sm text-ink-muted">
        <p>This erases your company for good: crew, hours, timesheets, job sites, plans, photos, bids and chat. We cannot bring it back.</p>
        {hasPlan && <p>Your subscription ends right away, without a refund for the rest of the month.</p>}
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-950">Save your hours first: open Reports and export them. You may need them for payroll and taxes.</p>
        {latest && (
          <Button type="button" variant="secondary" size="sm" icon={<Download className="h-4 w-4" />} onClick={() => downloadBackup(latest)}>Download last backup ({latest.period})</Button>
        )}
        <div>
          <label htmlFor="delete-confirm" className="mb-1.5 block font-medium text-ink">Type DELETE to confirm</label>
          <Input id="delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" />
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Keep my account</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={!ready}>Delete account</Button>
        </div>
      </form>
    </Modal>
  );
}
