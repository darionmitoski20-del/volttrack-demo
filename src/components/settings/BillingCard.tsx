import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CreditCard, ExternalLink, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useToast } from '@/components/ui/Toast';
import { Card, CardHeader, CardTitle, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import type { CompanyBilling } from '@/lib/database.types';

// Same packages as on the website (PLANS in volttrack-site/main.js) and in the billing edge function.
// A year costs 10 months.
export const PLANS = [
  { id: 'starter', name: 'Starter', price: 99, reads: 6, note: 'For small shops', features: ['Up to 10 workers', '6 AI plan readings a month', '30 questions about plans', 'Clock in and out with location', 'Timesheets and job costs', 'Team chat'] },
  { id: 'pro', name: 'Pro', price: 199, reads: 15, note: 'Most popular', features: ['Everything in Starter', 'Up to 25 workers', '15 AI plan readings a month', '100 questions about plans', 'Inspections and reports', 'Receipts scanned by AI'] },
  { id: 'business', name: 'Business', price: 399, reads: 40, note: 'For bigger shops', features: ['Everything in Pro', 'Bids: due dates, walkthroughs and amounts', 'Unlimited workers', '40 AI plan readings a month', 'Unlimited questions about plans', 'Setup help with your first job', 'Monthly data backups'] },
] as const;

const usd = (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2 })}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function callBilling(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke('billing', { body });
  if (error) {
    let msg = error.message;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b = await (error as any).context?.json?.();
      if (b?.error) msg = b.error;
    } catch { /* keep message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

function monthStart() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

const fmt = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');

/** Plan & billing: the company's package (Stripe), AI reads used this month, and buying / managing a plan. */
export function BillingCard() {
  const { companyId } = useCompanyContext();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState<string | null>(null);
  const [yearly, setYearly] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const wanted = params.get('plan');

  const billing = useQuery({
    queryKey: ['billing', companyId],
    queryFn: async (): Promise<CompanyBilling | null> => {
      const { data, error } = await supabase.from('company_billing').select('*').eq('company_id', companyId).maybeSingle();
      if (error) throw error;
      return data as CompanyBilling | null;
    },
  });

  const used = useQuery({
    queryKey: ['billing-usage', companyId],
    queryFn: async () => {
      const { count, error } = await supabase.from('plan_ai_usage').select('id', { count: 'exact', head: true })
        .eq('company_id', companyId).gte('created_at', monthStart());
      if (error) throw error;
      return count ?? 0;
    },
  });

  // Back from Stripe Checkout: save the subscription.
  const synced = useRef(false);
  useEffect(() => {
    const result = params.get('billing');
    if (!result || synced.current) return;
    synced.current = true;
    const sessionId = params.get('session_id');
    const next = new URLSearchParams(params);
    next.delete('billing');
    next.delete('session_id');
    next.delete('plan');
    if (result === 'success' && sessionId) {
      setBusy('sync');
      callBilling({ action: 'sync', company_id: companyId, session_id: sessionId })
        .then(() => showToast('Plan active', 'Thank you! Your plan is ready.'))
        .catch((e) => showToast('Could not confirm the payment', e instanceof Error ? e.message : String(e)))
        .finally(() => {
          setBusy(null);
          void qc.invalidateQueries({ queryKey: ['billing', companyId] });
        });
    } else if (result === 'cancel') {
      showToast('Payment cancelled', 'No plan was bought.');
    }
    setParams(next, { replace: true });
  }, [params, setParams, companyId, qc, showToast]);

  // Came from the pricing page: show this section.
  useEffect(() => {
    if (wanted || window.location.hash === '#billing') ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [wanted]);

  const returnUrl = () => `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/app/settings`;

  const buy = async (plan: string) => {
    setBusy(plan);
    try {
      const { url } = await callBilling({ action: 'checkout', company_id: companyId, plan, interval: yearly ? 'year' : 'month', return_url: returnUrl() });
      window.location.href = url;
    } catch (e) {
      showToast('Could not open payment', e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const portal = async () => {
    setBusy('portal');
    try {
      const { url } = await callBilling({ action: 'portal', company_id: companyId, return_url: returnUrl() });
      window.location.href = url;
    } catch (e) {
      showToast('Could not open billing', e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const refresh = async () => {
    setBusy('sync');
    try {
      await callBilling({ action: 'sync', company_id: companyId });
      await qc.invalidateQueries({ queryKey: ['billing', companyId] });
    } catch (e) {
      showToast('Could not refresh', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const b = billing.data;
  const live = b && ['active', 'trialing', 'past_due'].includes(b.status);
  const current = live ? PLANS.find((p) => p.id === b.plan) : undefined;
  const limit = live ? b.reads_per_month : null;
  const usedN = used.data ?? 0;

  return (
    <div ref={ref} id="billing" className="scroll-mt-20">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><CreditCard className="h-5 w-5" /> Plan &amp; billing</CardTitle>
        </CardHeader>
        <CardBody className="space-y-4">
          {busy === 'sync' && <p className="text-sm text-ink-muted">Checking your plan with Stripe…</p>}

          {live && current ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-navy-50 px-4 py-3">
              <div>
                <p className="font-semibold text-ink">
                  {current.name}{' '}
                  <Badge tone={b.status === 'past_due' ? 'warning' : 'success'}>{b.status === 'trialing' ? 'free trial' : b.status.replace('_', ' ')}</Badge>
                </p>
                <p className="text-sm text-ink-muted">
                  {b.status === 'trialing' && b.trial_end ? `Free until ${fmt(b.trial_end)}. ` : ''}
                  {b.current_period_end ? `Renews ${fmt(b.current_period_end)}.` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" loading={busy === 'sync'} onClick={refresh}>Refresh</Button>
                <Button variant="secondary" size="sm" icon={<ExternalLink className="h-4 w-4" />} loading={busy === 'portal'} onClick={portal}>Manage billing</Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">
              {b ? `Your plan is ${b.status}. Choose a plan to keep using AI plan reading.` : 'Pick a plan. Your first month is 50% off. Cancel anytime.'}
            </p>
          )}

          <div>
            <div className="mb-1 flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 text-ink"><Sparkles className="h-4 w-4 text-volt-600" /> AI plan reads this month</span>
              <span className="font-medium text-ink">{usedN}{limit ? ` / ${limit}` : ''}</span>
            </div>
            {limit ? (
              <div className="h-2 overflow-hidden rounded-full bg-navy-100">
                <div className={`h-full rounded-full ${usedN >= limit ? 'bg-red-500' : 'bg-volt-500'}`} style={{ width: `${Math.min(100, (usedN / limit) * 100)}%` }} />
              </div>
            ) : (
              <p className="text-xs text-ink-subtle">Without a plan: a few test reads per day.</p>
            )}
          </div>

          {!live && (
            <div className="flex w-fit gap-1 rounded-xl bg-navy-50 p-1" role="group" aria-label="Billing period">
              {[false, true].map((y) => (
                <button key={String(y)} type="button" aria-pressed={yearly === y} onClick={() => setYearly(y)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${yearly === y ? 'bg-white text-ink shadow-sm' : 'text-ink-muted'}`}>
                  {y ? 'Yearly · 2 months free' : 'Monthly'}
                </button>
              ))}
            </div>
          )}

          {!live && (
            <div className="grid gap-3 sm:grid-cols-3">
              {PLANS.map((p) => {
                const highlight = wanted ? wanted === p.id : p.id === 'pro';
                return (
                  <div key={p.id} className={`flex flex-col rounded-xl border p-4 ${highlight ? 'border-volt-500 ring-2 ring-volt-400/40' : 'border-navy-100'}`}>
                    <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">{p.note}</p>
                    <p className="mt-1 text-lg font-semibold text-ink">{p.name}</p>
                    <p className="text-2xl font-bold text-ink">{usd(yearly ? Math.round((p.price * 10) / 12) : p.price)}<span className="text-sm font-normal text-ink-muted">/mo</span></p>
                    <p className="mt-1 text-xs text-ink-muted">{yearly ? `Billed ${usd(p.price * 10)} a year.` : 'Billed monthly. Cancel anytime.'}</p>
                    {!b && <p className="mt-1 text-xs font-semibold text-emerald-700">First month {usd(p.price / 2)}</p>}
                    <ul className="mt-3 flex-1 space-y-1">
                      {p.features.map((f) => (
                        <li key={f} className="flex gap-1.5 text-xs text-ink-muted"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />{f}</li>
                      ))}
                    </ul>
                    <Button className="mt-4 w-full" variant={highlight ? 'primary' : 'secondary'} loading={busy === p.id} disabled={!!busy && busy !== p.id} onClick={() => buy(p.id)}>
                      Choose {p.name}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
