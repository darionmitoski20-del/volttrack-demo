// Electrician website demo (repo websitedmowolttrack): "Schedule a callback" form.
// Emails the request to the VoltTracking inbox through Resend. Saved in site_leads (source "website-demo callback").
// Secrets: RESEND_API_KEY. Optional: LEAD_TO, LEAD_FROM. Deploy with "Verify JWT" OFF.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = ['https://darionmitoski20-del.github.io', 'https://volttracking.app', 'https://demo.volttracking.app'];
const TO = Deno.env.get('LEAD_TO') ?? 'contact@volttracking.app';
const FROM = 'Website request <contact@volttracking.app>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim().slice(0, max) : '');

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const h = {
    'Access-Control-Allow-Origin': origin && ALLOWED.includes(origin) ? origin : ALLOWED[0]!,
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
    'Content-Type': 'application/json',
  };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);

  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return json({ error: 'not_configured' }, 503);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: 'bad_request' }, 400); }
  if (clean(b._honey, 50)) return json({ ok: true }); // bot trap

  const r = { name: clean(b.name, 120), phone: clean(b.phone, 40), time: clean(b.time, 120), need: clean(b.need, 1000), company: clean(b.company, 80) };
  if (!r.name) return json({ error: 'Please enter your name.' }, 400);
  if (r.phone.replace(/\D/g, '').length < 10) return json({ error: 'Please enter a phone number with area code.' }, 400);

  // At most 5 requests an hour from one address.
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || null;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  if (ip) {
    const { count } = await db.from('site_leads').select('id', { count: 'exact', head: true })
      .eq('ip', ip).eq('source', 'website-demo callback').gte('created_at', new Date(Date.now() - 3600_000).toISOString());
    if ((count ?? 0) >= 5) return json({ error: 'Too many requests. Please call us instead.' }, 429);
  }
  const { data: row } = await db.from('site_leads')
    .insert({ name: r.name, email: '-', phone: r.phone, company: r.company, source: 'website-demo callback', ip }).select('id').single();

  const rows: [string, string][] = [['Name', r.name], ['Phone', r.phone], ['Best time to call', r.time], ['What they need', r.need], ['Website', r.company]];
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM, to: [TO], subject: `New callback request: ${r.name}, ${r.phone}`,
      text: rows.map(([k, v]) => `${k}: ${v || '-'}`).join('\n'),
      html: `<div style="font-family:Arial,sans-serif;max-width:560px"><h2 style="margin:0 0 12px">New callback request</h2><table cellpadding="10" style="font-size:16px;border-collapse:collapse;width:100%">${rows.map(([k, v]) => `<tr><td style="color:#666;border-bottom:1px solid #eee;white-space:nowrap">${k}</td><td style="border-bottom:1px solid #eee"><b>${esc(v || '-')}</b></td></tr>`).join('')}</table></div>`,
    }),
  });
  if (!res.ok) { console.error(res.status, (await res.text()).slice(0, 300)); return json({ error: 'email_failed' }, 502); }
  if (row?.id) await db.from('site_leads').update({ emailed: true }).eq('id', row.id);
  return json({ ok: true });
});
