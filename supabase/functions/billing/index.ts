// VoltTracking — billing edge function (Stripe)
//
//   action "checkout" (owner)  : opens a Stripe Checkout page for a package, returns { url }
//   action "sync"     (owner)  : after Checkout (session_id) or any time: reads the subscription from Stripe
//                                and saves it in company_billing
//   action "cancel"   (owner)  : the plan runs until the end of the paid period and is not renewed
//   action "resume"   (owner)  : takes a cancellation back before that day
//   action "delete_account" (owner) : ends the plan now, removes the files, then deletes the company and its logins
//   action "portal"   (owner)  : Stripe customer portal (change card, cancel), returns { url }
//
//   Stripe webhook (header stripe-signature): a paid invoice turns the company on for a month, also every next month.
//     Events: invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted
//
// Deploy via the Supabase Dashboard: Edge Functions -> billing -> Code -> paste -> Deploy.
// "Verify JWT with legacy secret" must be OFF (this function checks the user itself).
//
// Secrets (Edge Functions -> Secrets):
//   STRIPE_SECRET_KEY      - Stripe secret key (sk_test_… for testing)
//   STRIPE_WEBHOOK_SECRET  - signing secret of the webhook (whsec_…)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY') ?? '';
const HOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') ?? '';

// The packages. Prices in US cents, per month. A year costs 10 months.
// Keep in step with src/components/settings/BillingCard.tsx and PLANS in the website's main.js.
const PLANS: Record<string, { name: string; price: number; reads: number; workers: string }> = {
  starter: { name: 'VoltTracking Starter', price: 9900, reads: 6, workers: 'up to 10 workers' },
  pro: { name: 'VoltTracking Pro', price: 19900, reads: 15, workers: 'up to 25 workers' },
  business: { name: 'VoltTracking Business', price: 39900, reads: 40, workers: 'unlimited workers' },
};

// First payment offer for a new company: half of the first month. On a yearly plan (10 months) that is 5%.
const OFFER = {
  month: { id: 'vt_month', name: 'Early access: first month 50% off', percent_off: '50' },
  year: { id: 'vt_year', name: 'Early access: half a month off', percent_off: '5' },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

/** Stripe API call with form-encoded parameters. */
// deno-lint-ignore no-explicit-any
async function stripe(path: string, params?: Record<string, string>, method = params ? 'POST' : 'GET'): Promise<any> {
  const url = `https://api.stripe.com/v1/${path}`;
  const r = await fetch(method === 'GET' && params ? `${url}?${new URLSearchParams(params)}` : url, {
    method,
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'POST' && params ? new URLSearchParams(params) : undefined,
  });
  const out = await r.json();
  if (!r.ok) throw new Error(`Stripe: ${out?.error?.message ?? r.status}`);
  return out;
}

/** The offer's coupon id; creates the coupon the first time. */
async function offerCoupon(interval: 'month' | 'year'): Promise<string> {
  const o = OFFER[interval];
  try {
    await stripe(`coupons/${o.id}`);
  } catch {
    await stripe('coupons', { id: o.id, name: o.name, percent_off: o.percent_off, duration: 'once' });
  }
  return o.id;
}

/** A one-time discount of this many percent. */
async function percentCoupon(percent: number): Promise<string> {
  const id = `vt_once_${percent}`;
  try { await stripe(`coupons/${id}`); } catch { await stripe('coupons', { id, name: `${percent}% off this payment`, percent_off: String(percent), duration: 'once' }); }
  return id;
}

/** Every file under these folders of a storage bucket. */
// deno-lint-ignore no-explicit-any
async function removeFolder(admin: any, bucket: string, folder: string): Promise<void> {
  for (;;) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 100 });
    if (error) throw error;
    if (!data?.length) return;
    // deno-lint-ignore no-explicit-any
    const files = data.filter((f: any) => f.id).map((f: any) => `${folder}/${f.name}`);
    // deno-lint-ignore no-explicit-any
    for (const d of data.filter((f: any) => !f.id)) await removeFolder(admin, bucket, `${folder}/${d.name}`);
    if (!files.length) return;
    const { error: e } = await admin.storage.from(bucket).remove(files);
    if (e) throw e;
  }
}

const LIVE = ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused'];

const iso = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null);

/** True only for a message that Stripe signed with our secret in the last 5 minutes. */
async function signed(raw: string, header: string): Promise<boolean> {
  if (!HOOK_SECRET) return false;
  const parts = header.split(',').map((x) => x.split('=') as [string, string]);
  const time = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (Math.abs(Date.now() / 1000 - Number(time)) > 300) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(HOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${time}.${raw}`)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return parts.some(([k, v]) => {
    if (k !== 'v1' || v.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ v.charCodeAt(i);
    return diff === 0;
  });
}

/** Saves one paid Stripe invoice. The database ignores an invoice it already has. */
// deno-lint-ignore no-explicit-any
async function saveInvoice(admin: any, inv: any): Promise<boolean> {
  const subId = inv.subscription ?? inv.parent?.subscription_details?.subscription;
  if (!subId || inv.status !== 'paid') return false;
  const sub = await stripe(`subscriptions/${typeof subId === 'string' ? subId : subId.id}`);
  const company = sub.metadata?.company_id;
  if (!company) return false;
  const { data: real } = await admin.rpc('real_company', { p_company: company });
  if (real !== true) return false;
  const year = sub.items?.data?.[0]?.price?.recurring?.interval === 'year';
  const { error } = await admin.rpc('client_paid_card', {
    p_company: company, p_invoice: inv.id, p_amount: (inv.amount_paid ?? 0) / 100, p_months: year ? 12 : 1,
    p_customer: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id ?? null, p_subscription: sub.id,
  });
  if (error) throw error;
  return true;
}

// deno-lint-ignore no-explicit-any
async function webhook(admin: any, raw: string): Promise<Response> {
  const e = JSON.parse(raw);
  const o = e.data?.object ?? {};
  if (e.type === 'invoice.paid') await saveInvoice(admin, o);
  if (e.type === 'invoice.payment_failed') {
    const subId = o.subscription ?? o.parent?.subscription_details?.subscription;
    if (subId) { const { error } = await admin.rpc('client_card_failed', { p_subscription: subId, p_invoice: o.id }); if (error) throw error; }
  }
  if (e.type === 'customer.subscription.updated' || e.type === 'customer.subscription.deleted') {
    const gone = e.type === 'customer.subscription.deleted';
    await admin.from('company_billing').update({ cancel_at_period_end: gone || !!o.cancel_at_period_end || !!o.cancel_at, ...(gone ? { stripe_subscription_id: null } : {}) }).eq('stripe_subscription_id', o.id);
  }
  return json({ received: true });
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const signature = req.headers.get('stripe-signature');
    if (signature) {
      const raw = await req.text();
      if (!(await signed(raw, signature))) return json({ error: 'Bad signature' }, 400);
      return await webhook(createClient(SB_URL, SB_SERVICE), raw);
    }
    const auth = req.headers.get('Authorization') ?? '';
    const userClient = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u.user) return json({ error: 'Not signed in' }, 401);
    const admin = createClient(SB_URL, SB_SERVICE);

    const body = await req.json();
    const { company_id, action } = body;
    const { data: member } = await admin.from('company_members').select('role')
      .eq('company_id', company_id).eq('user_id', u.user.id).in('status', ['active', 'locked']).maybeSingle();  // 'locked': turned off, but can pay
    if (!member) return json({ error: 'Not a member of this company' }, 403);
    if (member.role !== 'owner') return json({ error: 'Only the owner can manage the plan' }, 403);
    const { data: isDemo } = await admin.rpc('is_demo_company', { p_company: company_id });
    if (isDemo !== false) return json({ error: 'This is the demo. It has no real plan or account.' }, 403);
    if (!STRIPE_KEY && action !== 'delete_account') return json({ error: 'Card payments are not open yet. Write to contact@volttracking.app and we will help you right away.' }, 503);
    const { data: client } = await admin.rpc('client_checkout', { p_company: company_id });  // null = not a client company

    const { data: billing } = await admin.from('company_billing').select('*').eq('company_id', company_id).maybeSingle();

    // ------------------------------------------------------------------ open Checkout
    if (action === 'checkout') {
      const planId = client?.plan ?? body.plan;
      const plan = PLANS[planId];
      if (!plan) return json({ error: 'Unknown plan' }, 400);
      const interval = !client && body.interval === 'year' ? 'year' : 'month';
      const back = typeof body.return_url === 'string' && /^https?:\/\//.test(body.return_url) ? body.return_url : null;
      if (!back) return json({ error: 'return_url is required' }, 400);
      const sep = back.includes('?') ? '&' : '?';

      // Already paying: change the package in the portal instead of a second subscription.
      if (billing?.stripe_subscription_id && ['active', 'trialing', 'past_due'].includes(billing.status)) {
        // A client whose card failed fixes the card instead of paying twice.
        if (client && billing.status === 'past_due' && billing.stripe_customer_id) {
          const s = await stripe('billing_portal/sessions', { customer: billing.stripe_customer_id, return_url: back });
          return json({ url: s.url });
        }
        return json({ error: 'You already have a plan. Use "Manage billing" to change or cancel it.' }, 409);
      }

      const { data: company } = await admin.from('companies').select('name, email').eq('id', company_id).maybeSingle();
      const p: Record<string, string> = {
        mode: 'subscription',
        client_reference_id: company_id,
        'metadata[company_id]': company_id,
        'metadata[plan]': planId,
        'subscription_data[metadata][company_id]': company_id,
        'subscription_data[metadata][plan]': planId,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(interval === 'year' ? plan.price * 10 : plan.price),
        'line_items[0][price_data][recurring][interval]': interval,
        'line_items[0][price_data][product_data][name]': plan.name,
        'line_items[0][price_data][product_data][description]': `${plan.workers}, ${plan.reads} AI plan readings a month`,
        // Tax category: Software as a service, business use (needed when Stripe Tax is on).
        'line_items[0][price_data][product_data][tax_code]': 'txcd_10103001',
        success_url: `${back}${sep}billing=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${back}${sep}billing=cancel`,
      };
      // First month 50% off, only for a company that never had a plan. (Stripe takes a discount or a promo code box, not both.)
      if (client) { if (client.percent > 0) p['discounts[0][coupon]'] = await percentCoupon(client.percent); }
      else if (!billing) p['discounts[0][coupon]'] = await offerCoupon(interval);
      else p.allow_promotion_codes = 'true';
      if (billing?.stripe_customer_id) p.customer = billing.stripe_customer_id;
      else if (client?.email || company?.email) p.customer_email = client?.email || company!.email;
      const session = await stripe('checkout/sessions', p);
      return json({ url: session.url });
    }

    // ------------------------------------------------------------------ read the subscription from Stripe
    if (action === 'sync') {
      // deno-lint-ignore no-explicit-any
      let sub: any = null;
      let customer: string | null = billing?.stripe_customer_id ?? null;
      if (typeof body.session_id === 'string' && body.session_id.startsWith('cs_')) {
        const s = await stripe(`checkout/sessions/${body.session_id}`, { 'expand[]': 'subscription' }, 'GET');
        if (s.client_reference_id !== company_id) return json({ error: 'This payment belongs to another company' }, 403);
        sub = s.subscription;
        if (client) {
          if (s.payment_status === 'paid' && s.invoice) await saveInvoice(admin, await stripe(`invoices/${typeof s.invoice === 'string' ? s.invoice : s.invoice.id}`));
          return json({ ok: true, paid: s.payment_status === 'paid' });
        }
        customer = s.customer ?? customer;
      } else if (billing?.stripe_subscription_id) {
        sub = await stripe(`subscriptions/${billing.stripe_subscription_id}`, undefined, 'GET');
      }
      if (!sub || client) return json({ billing });

      const planId = sub.metadata?.plan ?? billing?.plan;
      const plan = PLANS[planId];
      if (!plan) return json({ error: 'Unknown plan on the subscription' }, 400);
      const item = sub.items?.data?.[0];
      const row = {
        company_id,
        plan: planId,
        reads_per_month: plan.reads,
        status: sub.status,
        stripe_customer_id: customer,
        stripe_subscription_id: sub.id,
        current_period_end: iso(sub.current_period_end ?? item?.current_period_end),
        trial_end: iso(sub.trial_end),
        cancel_at_period_end: !!sub.cancel_at_period_end || !!sub.cancel_at,
        updated_at: new Date().toISOString(),
      };
      const { error } = await admin.from('company_billing').upsert(row);
      if (error) throw error;
      return json({ billing: row });
    }

    // ------------------------------------------------------------------ cancel / take the cancellation back
    if (action === 'cancel' || action === 'resume') {
      if (!billing?.stripe_subscription_id || !LIVE.includes(billing.status)) return json({ error: 'There is no active plan' }, 400);
      const sub = await stripe(`subscriptions/${billing.stripe_subscription_id}`, { cancel_at_period_end: String(action === 'cancel') });
      const row = {
        cancel_at_period_end: !!sub.cancel_at_period_end,
        status: sub.status,
        current_period_end: iso(sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end) ?? billing.current_period_end,
        updated_at: new Date().toISOString(),
      };
      const { error } = await admin.from('company_billing').update(row).eq('company_id', company_id);
      if (error) throw error;
      return json({ billing: { ...billing, ...row } });
    }

    // ------------------------------------------------------------------ delete the company and everything in it
    if (action === 'delete_account') {
      if (body.confirm !== 'DELETE') return json({ error: 'Type DELETE to confirm' }, 400);
      // 1. No more charges. If Stripe cannot be reached, stop here: never delete a company that is still being charged.
      if (billing?.stripe_subscription_id && LIVE.includes(billing.status)) {
        if (!STRIPE_KEY) return json({ error: 'The plan could not be cancelled, so nothing was deleted. Please contact us.' }, 500);
        const s = await stripe(`subscriptions/${billing.stripe_subscription_id}`);
        if (s.status !== 'canceled') await stripe(`subscriptions/${billing.stripe_subscription_id}`, undefined, 'DELETE');
        await admin.from('company_billing').update({ status: 'canceled' }).eq('company_id', company_id);
      }
      // 2. Files.
      const ids = async (table: string, col: string) => {
        const { data, error } = await admin.from(table).select(col).eq('company_id', company_id);
        if (error) throw error;
        // deno-lint-ignore no-explicit-any
        return (data as any[]).map((r) => r[col] as string);
      };
      for (const b of ['plans', 'garage', 'company-logos', 'chat-attachments']) await removeFolder(admin, b, company_id);
      for (const s of await ids('job_sites', 'id')) await removeFolder(admin, 'material-photos', `materials/${s}`);
      for (const v of await ids('vehicles', 'id')) for (const f of ['docs', 'files']) await removeFolder(admin, 'vehicle-files', `${f}/${v}`);
      for (const p of await ids('company_members', 'user_id')) {
        const { count } = await admin.from('company_members').select('id', { count: 'exact', head: true }).eq('user_id', p).neq('company_id', company_id);
        if (!count) for (const b of ['avatars', 'ask-volt']) await removeFolder(admin, b, p);
      }
      // 3. The company, its data and the logins.
      const { error } = await admin.rpc('delete_company', { p_company: company_id });
      if (error) throw error;
      return json({ ok: true });
    }

    // ------------------------------------------------------------------ customer portal
    if (action === 'portal') {
      if (!billing?.stripe_customer_id) return json({ error: 'No plan yet' }, 400);
      const back = typeof body.return_url === 'string' && /^https?:\/\//.test(body.return_url) ? body.return_url : null;
      if (!back) return json({ error: 'return_url is required' }, 400);
      const s = await stripe('billing_portal/sessions', { customer: billing.stripe_customer_id, return_url: back });
      return json({ url: s.url });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
Deno.serve(handler);
