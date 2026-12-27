import { useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { FormField, Input, Select } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { ago, cents, costly, setup, standing, stuck, type Client } from './admin';
import { Switch } from './Switch';
import { day, usd } from './api';

type Act = (key: string, name: string, args: Record<string, unknown>, done: string) => Promise<boolean>;

/** Everything about one company: contact, links, plan, more days, discount, payments. */
export function ClientDetails({ c, demo, busy, act, onSwitch, onClose }: { c: Client; demo: boolean; busy: string | null; act: Act; onSwitch: () => void; onClose: () => void }) {
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState('1');
  const [method, setMethod] = useState('Card');
  const [discount, setDiscount] = useState(String(c.discount || ''));
  const base = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/c/`;
  const first = c.payments.length === 0;

  const steps = setup(c.usage);
  const paidTotal = c.payments.reduce((n, p) => n + Number(p.amount), 0);
  const aiParts = ([['Reading plans', c.ai.plans], ['Questions about plans', c.ai.questions], ['Ask Volt', c.ai.ask_volt], ['Photos, receipts and lists', c.ai.scans]] as const).filter(([, n]) => n > 0);

  const setCount = (m: string) => {
    setMonths(m);
    setAmount(String(Math.round((c.next_amount + c.price * (Number(m) - 1)) * 100) / 100));
  };
  const openPay = () => { setPaying(true); setCount('1'); };

  return (
    <Modal open onClose={onClose} title={c.company} className="sm:max-w-xl">
      <div className="space-y-7">
        <div className="flex items-center justify-between gap-4 rounded-xl bg-navy-50 px-4 py-3">
          <div><p className="font-medium text-ink">{standing(c)}</p><p className="text-sm text-ink-muted">Last opened: {ago(c.last_seen_at).toLowerCase()}</p></div>
          <Switch on={!c.locked} disabled={busy === c.id} label={`App for ${c.company}`} onChange={onSwitch} />
        </div>

        <section>
          <h3 className="text-base font-semibold text-ink">Set up, {steps.filter((s) => s.done).length} of 5</h3>
          {stuck(c) && <p className="text-sm text-ink-muted">They stopped here. A short call can get them going.</p>}
          <ul className="mt-2 divide-y divide-navy-100 text-sm">
            {steps.map((s) => (
              <li key={s.label} className="flex items-start gap-3 py-2">
                {s.done ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-label="Done" /> : <span role="img" aria-label="Not done" className="m-0.5 mt-1 h-3 w-3 shrink-0 rounded-full border border-navy-300" />}
                <span className="w-32 shrink-0 text-ink">{s.label}</span>
                <span className="min-w-0 text-ink-muted">{s.done ? s.detail : 'Not yet'}</span>
              </li>
            ))}
          </ul>
          {c.usage.last_hours && <p className="mt-1 text-sm text-ink-muted">Last shift: {day(c.usage.last_hours)}</p>}
        </section>

        <section>
          <h3 className="mb-2 text-base font-semibold text-ink">AI cost and what they pay</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-ink-muted"><th className="py-1 font-normal"><span className="sr-only">When</span></th><th className="py-1 text-right font-normal">AI costs you</th><th className="py-1 text-right font-normal">They pay</th></tr></thead>
            <tbody className="divide-y divide-navy-100 tabular-nums text-ink">
              <tr><td className="py-2">This month</td><td className={cn('py-2 text-right font-medium', costly(c) && 'text-red-700')}>{cents(c.ai.month)}</td><td className="py-2 text-right">{c.status === 'paid' ? usd(c.price) : c.paid_until ? 'Payment late' : 'Nothing yet'}</td></tr>
              <tr><td className="py-2">Since the start</td><td className="py-2 text-right font-medium">{cents(c.ai.total)}</td><td className="py-2 text-right">{usd(paidTotal)}</td></tr>
            </tbody>
          </table>
          {aiParts.length > 0 && <p className="mt-2 text-sm text-ink-muted">This month: {aiParts.map(([label, n], i) => `${i ? label.replace(/^(Reading|Questions|Photos)/, (w) => w.toLowerCase()) : label} ${cents(n)}`).join(', ')}.</p>}
          {costly(c) && <p className="mt-2 text-sm text-red-700">The AI costs more than half of their {usd(c.price)} plan.</p>}
        </section>

        <section className="text-sm">
          <h3 className="mb-1 text-base font-semibold text-ink">Contact</h3>
          <p className="text-ink">{c.contact}</p>
          <p className="break-all"><a className="text-ink underline" href={`mailto:${c.email}`}>{c.email}</a></p>
          {c.phone && <p><a className="text-ink underline" href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>{c.phone}</a></p>}
        </section>

        <section>
          <h3 className="text-base font-semibold text-ink">Links to send</h3>
          <p className="mb-2 text-sm text-ink-muted">{c.trial_started_at ? 'Whoever has the link can join this company.' : `The ${c.trial_days} days start when one of them is opened.`}</p>
          {([['Owner', c.owner_token], ['Crew', c.crew_token]] as const).map(([who, token]) => (
            <div key={who} className="flex items-center gap-3 border-b border-navy-100 py-2 last:border-0">
              <span className="w-14 shrink-0 text-sm text-ink-muted">{who}</span>
              <a href={base + token} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm text-ink underline">{base.replace(/^https?:\/\//, '') + token}</a>
              <CopyButton value={base + token} />
            </div>
          ))}
          {!demo && <Button size="sm" className="mt-3" loading={busy === 'pins'} onClick={() => void act('pins', 'admin_reset_pins', { p_account: c.id }, 'The owner chooses a new PIN next time')}>Owner forgot the PIN</Button>}
        </section>

        <section className="space-y-4">
          <h3 className="text-base font-semibold text-ink">Plan and time</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Plan" htmlFor="c-plan">
              <Select id="c-plan" value={c.plan} disabled={busy === 'plan'} onChange={(e) => void act('plan', 'admin_set_plan', { p_account: c.id, p_plan: e.target.value }, 'Plan changed')}>
                <option value="starter">Starter, $99 a month</option><option value="pro">Pro, $199 a month</option><option value="business">Business, $399 a month</option>
              </Select>
            </FormField>
            <FormField label="Discount on the next payment" htmlFor="c-off">
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void act('discount', 'admin_set_discount', { p_account: c.id, p_percent: Math.round(Number(discount) || 0) }, 'Discount saved'); }}>
                <span className="relative flex-1"><Input id="c-off" inputMode="numeric" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/\D/g, '').slice(0, 3))} className="pr-8" /><span className="absolute right-3 top-3 text-sm text-ink-muted">%</span></span>
                <Button type="submit" loading={busy === 'discount'}>Save</Button>
              </form>
            </FormField>
          </div>
          <p className="text-sm text-ink-muted">Next payment: <span className="font-medium text-ink">{usd(c.next_amount)}</span>{first && c.discount <= 50 ? ', the first month is 50% off.' : c.discount > 0 ? `, with ${c.discount}% off.` : '.'}</p>
          <div>
            <p className="mb-1.5 text-sm font-medium text-ink">{c.paid_until ? 'Give more days' : 'Make the trial longer'}</p>
            <div className="flex gap-2">
              {[3, 7, 14].map((n) => <Button key={n} className="flex-1" loading={busy === `d${n}`} onClick={() => void act(`d${n}`, 'admin_add_days', { p_account: c.id, p_days: n }, `${n} more days for ${c.company}`)}>+{n} days</Button>)}
            </div>
          </div>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-ink">Payments</h3>
            {!paying && <Button size="sm" onClick={openPay}>Add a payment</Button>}
          </div>
          {paying && (
            <form className="mb-4 space-y-4 rounded-xl bg-navy-50 p-4" onSubmit={async (e) => {
              e.preventDefault();
              if (await act('pay', 'admin_record_payment', { p_account: c.id, p_amount: Number(amount), p_method: method, p_months: Number(months) }, `Payment saved for ${c.company}`)) setPaying(false);
            }}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <FormField label="For" htmlFor="p-m"><Select id="p-m" value={months} onChange={(e) => setCount(e.target.value)}><option value="1">1 month</option><option value="3">3 months</option><option value="6">6 months</option><option value="12">12 months</option></Select></FormField>
                <FormField label="Amount ($)" htmlFor="p-a"><Input id="p-a" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} /></FormField>
                <FormField label="How" htmlFor="p-h" className="col-span-2 sm:col-span-1"><Select id="p-h" value={method} onChange={(e) => setMethod(e.target.value)}><option>Card</option><option>Other</option></Select></FormField>
              </div>
              {c.locked && <p className="text-sm text-ink-muted">Saving this turns the app on.</p>}
              <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setPaying(false)}>Cancel</Button><Button type="submit" variant="primary" loading={busy === 'pay'} disabled={amount === '' || Number.isNaN(Number(amount))}>Save payment</Button></div>
            </form>
          )}
          {c.payments.length === 0 ? <p className="text-sm text-ink-muted">Nothing paid yet.</p> : (
            <ul className="divide-y divide-navy-100">
              {c.payments.map((p, i) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium text-ink"><span className="tabular-nums">{usd(p.amount)}</span> on {day(p.paid_at)}</p>
                    <p className="text-ink-muted"><span className="capitalize">{p.plan}</span>, {day(p.period_start)} to {day(p.period_end)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{p.source === 'manual' ? `${p.method}, added by you` : p.method}</Badge>
                    {i === 0 && p.source === 'manual' && (
                      <button type="button" aria-label="Delete this payment" disabled={busy === p.id} onClick={() => void act(p.id, 'admin_undo_payment', { p_payment: p.id }, 'Payment deleted')} className="rounded-lg p-2 text-ink-muted hover:bg-navy-100 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {demo && <p className="mt-2 text-sm text-ink-muted">Demo payments. No money moved.</p>}
        </section>
      </div>
    </Modal>
  );
}
