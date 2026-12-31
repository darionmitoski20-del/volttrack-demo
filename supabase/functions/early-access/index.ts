// VoltTracking website: early access form.
// Saves the sign-up, emails it to the team, and sends the person a thank-you email
// from contact@volttracking.app through Resend (resend.com).
//
// Secrets (Edge Functions > Secrets): RESEND_API_KEY (required).
// Optional: LEAD_TO (default contact@volttracking.app), LEAD_FROM (default "VoltTracking <contact@volttracking.app>").
// Deploy with "Verify JWT" OFF: the website calls it without signing in.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = ['https://darionmitoski20-del.github.io', 'https://volttracking.app', 'https://www.volttracking.app', 'http://localhost:8811'];
const TO = Deno.env.get('LEAD_TO') ?? 'contact@volttracking.app';
const FROM = Deno.env.get('LEAD_FROM') ?? 'VoltTracking <contact@volttracking.app>';
const DEMO = 'https://app.volttracking.app/';

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ALLOWED.includes(origin) ? origin : ALLOWED[0],
    'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const clean = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function thankYou(first: string) {
  const hi = first ? `Hi ${esc(first)},` : 'Hi,';
  const text = [
    first ? `Hi ${first},` : 'Hi,', '',
    "Thanks for asking for a VoltTracking free trial. We got your request!", '',
    "We'll email you as soon as your account is ready. Your 14 free days start then. After that, your first month is 50% off. There is no setup fee, and no credit card is needed to start.", '',
    `While you wait, try the live demo: ${DEMO}`, '',
    'Questions, or want a quick walkthrough for your crew? Just reply to this email.', '',
    'The VoltTracking team', 'contact@volttracking.app',
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1b1e21">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden" cellspacing="0" cellpadding="0">
<tr><td style="background:#101113;padding:22px 28px;color:#ffffff;font-size:22px;font-weight:bold"><span style="color:#ffc928">&#9889;</span> VoltTracking</td></tr>
<tr><td style="padding:30px 28px 8px;font-size:16px;line-height:1.6">
<p style="margin:0 0 16px">${hi}</p>
<p style="margin:0 0 16px"><b>Thanks for asking for a VoltTracking free trial. We got your request!</b></p>
<p style="margin:0 0 16px">We'll email you as soon as your account is ready. Your <b>14 free days</b> start then. After that, your <b>first month is 50% off</b>. There is no setup fee, and no credit card is needed to start.</p>
<p style="margin:0 0 24px">While you wait, try the live demo:</p>
<p style="margin:0 0 28px"><a href="${DEMO}" style="background:#ffc928;color:#111;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:8px;display:inline-block">Try the live demo</a></p>
<p style="margin:0 0 16px">Questions, or want a quick walkthrough for your crew? Just reply to this email.</p>
<p style="margin:0 0 28px">The VoltTracking team<br><a href="mailto:contact@volttracking.app" style="color:#8a6a00">contact@volttracking.app</a></p>
</td></tr>
<tr><td style="padding:16px 28px;background:#f8f8f6;color:#777;font-size:12px">You got this email because you asked for a free trial on the VoltTracking website.</td></tr>
</table></td></tr></table></body></html>`;
  return { text, html };
}

// People who ask for a website (volttracking.app/website) get their own message.
function thankYouWebsite(first: string) {
  const lines = [
    first ? `Hi ${first},` : 'Hi,',
    'Thanks for asking about a website for your company. We got your request and will contact you soon.',
    'To get ready, you can reply to this email with your phone number, the towns you work in, your services and a few photos of your own jobs.',
    `You can also try VoltTracking, our app for your crew, here: ${DEMO}`,
    'The VoltTracking team\ncontact@volttracking.app',
  ];
  return {
    text: lines.join('\n\n'),
    html: `<div style="max-width:560px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1b1e21">${lines.map((l) => `<p style="margin:0 0 16px">${esc(l).replace('\n', '<br>')}</p>`).join('')}</div>`,
  };
}

async function send(key: string, body: Record<string, unknown>) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return json({ error: 'not_configured' }, 503);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (clean(b._honey)) return json({ ok: true }); // bot trap

  const lead = {
    name: clean(b.name, 120), email: clean(b.email, 200).toLowerCase(), company: clean(b.company, 160),
    phone: clean(b.phone, 40), crew: clean(b.crew, 20), plan: clean(b.plan, 20), source: clean(b.source, 60),
  };
  // Where the person first came from (Facebook, Google, an ad), kept by the website: from.js
  const mark = (v: unknown) => clean(v, 80).toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').trim().slice(0, 40) || null;
  if (!lead.name) return json({ error: 'Please enter your name.' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email)) return json({ error: 'Please enter a valid email.' }, 400);

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || null;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  // Simple limits: 3 sign-ups per email and 10 per IP an hour.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const [{ count: byEmail }, { count: byIp }] = await Promise.all([
    db.from('site_leads').select('id', { count: 'exact', head: true }).ilike('email', lead.email).gte('created_at', since),
    ip ? db.from('site_leads').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('created_at', since) : Promise.resolve({ count: 0 }),
  ]);
  if ((byEmail ?? 0) >= 3 || (byIp ?? 0) >= 10) return json({ error: 'Too many sign-ups. Please try again later or email contact@volttracking.app.' }, 429);

  const { data: row } = await db.from('site_leads').insert({ ...lead, ip, came_from: mark(b.came_from), ad: mark(b.ad) }).select('id').single();

  const site = lead.source === 'website-package';
  const rows: [string, string][] = [
    ['Name', lead.name], ['Email', lead.email], ['Company', lead.company], ['Phone', lead.phone],
    ['Electricians', lead.crew], ['Plan', lead.plan || 'Not sure yet'], ['Form', lead.source],
  ];
  try {
    await send(key, {
      from: FROM, to: [TO], reply_to: lead.email,
      subject: `${site ? 'New website request' : 'New VoltTracking free trial'}: ${lead.name}${lead.company ? ` (${lead.company})` : ''}`,
      text: rows.map(([k, v]) => `${k}: ${v || '-'}`).join('\n'),
      html: `<table cellpadding="8" style="font-family:Arial,sans-serif;font-size:15px;border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#666;border-bottom:1px solid #eee">${k}</td><td style="border-bottom:1px solid #eee"><b>${esc(v || '-')}</b></td></tr>`).join('')}</table>`,
    });
    const first = lead.name.split(' ')[0] ?? '';
    const t = site ? thankYouWebsite(first) : thankYou(first);
    await send(key, { from: FROM, to: [lead.email], reply_to: TO, subject: site ? 'We got your website request' : "Your VoltTracking free trial request", text: t.text, html: t.html });
    if (row?.id) await db.from('site_leads').update({ emailed: true }).eq('id', row.id);
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    // The sign-up is saved even if the email failed.
    return json({ error: 'email_failed', saved: !!row?.id }, 502);
  }
});
