// VoltTracking: sends one notification by email and as a phone alert (push).
//
//   { action: 'key' }                    -> { key }  public push key, used by the app to turn on phone alerts
//   { action: 'deliver', id, secret }    called by the database trigger (migration 0062) for every new notification
//   { action: 'feedback', id, secret }   called by send_feedback (migration 0071): emails one message to our mailbox
//   { action: 'client_event', id, secret } called for client companies (migration 0073): the welcome mail with the links,
//                                        reminders to the owner, and news for our own mailbox
//   { action: 'sample', secret }         sends the hours reminder to our own mailbox, to see how it looks (kind: 'inspection' for the other one)
//
// Secrets: RESEND_API_KEY (already set for the website forms). The push keys make themselves on first use
// and stay in the database, readable only by this function.
// Deploy with "Verify JWT" OFF: the database calls it with its own secret.

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const APP = 'https://app.volttracking.app';
const FROM = 'VoltTracking <contact@volttracking.app>';
const OUR_MAILBOX = 'contact@volttracking.app';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

type Keys = { public: string; private: string };
async function config(): Promise<{ secret: string; keys: Keys }> {
  const read = async () => {
    const { data, error } = await db.rpc('notify_config');
    if (error) throw error;
    return data as Record<string, string>;
  };
  let c = await read();
  if (!c.push_keys) {
    const k = webpush.generateVAPIDKeys();
    const { error } = await db.rpc('notify_set_push_keys', { p_public: k.publicKey, p_private: k.privateKey });
    if (error) throw error;
    c = await read(); // if two calls raced, both use the pair that was saved first
  }
  return { secret: c.notify_secret, keys: JSON.parse(c.push_keys) };
}

const BUTTONS: Record<string, string> = { chat: 'Open chat', shift_open: 'Open VoltTracking', inspection_result: 'Open inspections', plan_ready: 'Open the plans', punch_list: 'Open punch list', hours_changed: 'See my hours', storage_low: 'Open storage' };

/** Where a tap leads, and the words on the email button. The newer types carry their own link (migration 0082). */
function target(type: string, owner: boolean, link: string | null = null): { path: string; button: string } {
  if (link !== null) return { path: (owner ? '/app' : '/me') + link, button: BUTTONS[type] ?? 'Open VoltTracking' };
  if (type === 'timesheet_reminder') return { path: '/me/timesheets', button: 'Submit my hours' };
  if (type === 'inspection_reminder') return { path: owner ? '/app/inspections' : '/me/inspections', button: 'Open inspections' };
  if (type.startsWith('crew_')) return { path: '/me/crew/hours', button: 'Open crew hours' };
  if (type === 'manager') return { path: '/me/crew', button: 'Open my crew' };
  if (type === 'schedule') return { path: owner ? '/app/schedule' : '/me/schedule', button: 'Open schedule' };
  if (type.startsWith('timesheet_') || type === 'reminder_sent') return owner ? { path: '/app/timesheets', button: 'Open timesheets' } : { path: '/me/timesheets', button: 'Open my timesheets' };
  return { path: owner ? '/app' : '/me', button: 'Open VoltTracking' };
}

async function sendEmail(to: string, company: string, n: { title: string; message: string }, t: { path: string; button: string }, opt: { why?: string; more?: string; moreHtml?: string; subject?: string } = {}): Promise<boolean> {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return false;
  const url = APP + t.path;
  const why = opt.why ?? `You got this email because you are on the ${company} crew in VoltTracking.`;
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f2;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1b1e21">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden" cellspacing="0" cellpadding="0">
<tr><td style="background:#0d1526;padding:18px 26px;color:#ffffff;font-size:19px;font-weight:bold"><span style="color:#f5c400">&#9889;</span> VoltTracking</td></tr>
<tr><td style="padding:28px 26px 30px;font-size:16px;line-height:1.55">
<p style="margin:0 0 4px;font-size:13px;color:#6b7280">${esc(company)}</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${esc(n.title)}</h1>
<p style="margin:0 0 24px">${esc(n.message)}</p>
<a href="${url}" style="background:#f5c400;color:#0d1526;text-decoration:none;font-weight:bold;padding:13px 22px;border-radius:8px;display:inline-block">${t.button}</a>
${opt.moreHtml ?? ''}
</td></tr>
<tr><td style="padding:14px 26px;background:#f8f8f6;color:#6b7280;font-size:12px">${esc(why)}</td></tr>
</table></td></tr></table></body></html>`;
  const body = JSON.stringify({ from: FROM, to: [to], reply_to: OUR_MAILBOX, subject: opt.subject ?? `${n.title} (${company})`, html, text: `${n.title}\n\n${n.message}\n\n${t.button}: ${url}\n\n${opt.more ? `${opt.more}\n\n` : ''}${why}` });
  // A whole crew at once can hit Resend's per-second limit: try again a little later.
  for (let i = 0; i < 5; i++) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body });
    if (r.ok) return true;
    const text = (await r.text()).slice(0, 200);
    if (r.status !== 429 && r.status < 500) { console.error('email', r.status, text); return false; }
    await wait(700 * (i + 1) + Math.random() * 900);
  }
  return false;
}

type Phone = { id: string; endpoint: string; p256dh: string; auth: string };
async function sendPush(userId: string, companyId: string, keys: Keys, n: { title: string; message: string }, path: string, tag?: string): Promise<boolean> {
  const { data, error } = await db.rpc('push_targets', { p_user: userId, p_company: companyId });
  if (error) throw error;
  const subs = data as Phone[] | null;
  const payload = JSON.stringify({ title: n.title, body: n.message, url: path, tag });
  const vapidDetails = { subject: 'mailto:contact@volttracking.app', publicKey: keys.public, privateKey: keys.private };
  const done = await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails, TTL: 24 * 3600, urgency: 'high' });
      return true;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('id', s.id); // the app was removed from that phone
      else console.error('push', status, e instanceof Error ? e.message : String(e));
      return false;
    }
  }));
  return done.some(Boolean);
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const { secret, keys } = await config();
    if (body.action === 'key') return json({ key: keys.public });
    if (!secret || body.secret !== secret) return json({ error: 'Not allowed' }, 403);
    if (body.action === 'sample') {
      const [type, n] = body.kind === 'inspection'
        ? ['inspection_reminder', { title: 'Inspection tomorrow: Rough-in', message: 'Westfield Elementary, Tue, Dec 29 at 9:00 AM. Inspector: J. Smith. Make sure everything is ready.' }] as const
        : ['timesheet_reminder', { title: 'Submit your hours', message: 'Your hours for Dec 21-27 are not submitted yet. 38h 30m recorded so far. Check them and tap Submit.' }] as const;
      return json({ mailed: await sendEmail(OUR_MAILBOX, 'Demo Electric Co', n, target(type, false)) });
    }
    if (body.action === 'feedback' && typeof body.id === 'string') {
      const { data: f, error: fe } = await db.from('feedback').select('*').eq('id', body.id).maybeSingle();
      if (fe) throw fe;
      if (!f || f.emailed_at) return json({ ok: true, skipped: true });
      const canReply = f.email && !/\.example$/.test(f.email);
      const rows: [string, string][] = [['From', `${f.name ?? '-'} (${f.role})`], ['Company', f.company ?? '-'], ['Email', f.email ?? '-'], ['Page', f.page ?? '-']];
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: FROM, to: [OUR_MAILBOX], ...(canReply ? { reply_to: f.email } : {}),
          subject: `${f.category}: ${f.company ?? 'VoltTracking'}`.slice(0, 180),
          text: `${f.message}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}`,
          html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#1b1e21;max-width:560px"><p style="white-space:pre-wrap;margin:0 0 20px">${esc(f.message)}</p><p style="font-size:14px;color:#6b7280;border-top:1px solid #e5e7eb;padding-top:12px">${rows.map(([k, v]) => `${k}: ${esc(v)}`).join('<br>')}</p></div>`,
        }),
      });
      if (!r.ok) { console.error('feedback email', r.status, (await r.text()).slice(0, 200)); return json({ ok: false }, 502); }
      await db.from('feedback').update({ emailed_at: new Date().toISOString() }).eq('id', f.id);
      return json({ ok: true, mailed: true });
    }
    if (body.action === 'client_event' && typeof body.id === 'string') {
      const { data: e, error: ee } = await db.from('client_events').select('id, audience, kind, title, message, emailed_at, account:client_accounts(sample, contact_name, email, phone, owner_token, crew_token, company:companies(name))').eq('id', body.id).maybeSingle();
      if (ee) throw ee;
      const a = e?.account as unknown as { sample: boolean; contact_name: string; email: string; phone: string | null; owner_token: string; crew_token: string; company: { name: string } } | null;
      if (!e || !a || e.emailed_at || a.sample || /\.example$/.test(a.email)) return json({ ok: true, skipped: true });
      const company = a.company.name;
      const owner = { path: `/c/${a.owner_token}`, button: 'Open VoltTracking' };
      let ok: boolean;
      if (e.audience === 'admin') {
        ok = await sendEmail(OUR_MAILBOX, company, { title: e.title, message: `${e.message} ${[a.contact_name, a.email, a.phone].filter(Boolean).join(', ')}`.trim() }, { path: '', button: 'VoltTracking' }, { why: 'Sent to you as the administrator of VoltTracking.', subject: e.title });
      } else if (e.kind === 'welcome') {
        const crew = `${APP}/c/${a.crew_token}`;
        const first = a.contact_name.split(' ')[0];
        ok = await sendEmail(a.email, company, { title: `${first ? `${first}, your` : 'Your'} VoltTracking account is ready`, message: 'Open it with the button below, enter your name and choose a 4-digit PIN. Your 14 free days start then. No credit card is needed.' }, owner, {
          why: 'You got this email because you asked for a VoltTracking free trial. The button is your private owner link, so please do not share it.',
          subject: `VoltTracking is ready for ${company}`,
          more: `For your crew, send them this link instead: ${crew}\n\nQuestions? Just reply to this email.`,
          moreHtml: `<p style="margin:26px 0 6px"><b>For your crew</b></p><p style="margin:0 0 16px">Send them this link. They see only their own side:<br><a href="${crew}" style="color:#0d1526;word-break:break-all">${crew}</a></p><p style="margin:0">Questions? Just reply to this email.</p>`,
        });
      } else {
        ok = await sendEmail(a.email, company, e, owner, { why: `You got this email because you are the owner of ${company} in VoltTracking.` });
      }
      if (ok) await db.from('client_events').update({ emailed_at: new Date().toISOString() }).eq('id', e.id);
      return json({ ok, mailed: ok }, ok ? 200 : 502);
    }
    if (body.action !== 'deliver' || typeof body.id !== 'string') return json({ error: 'Unknown action' }, 400);

    const { data: n, error } = await db.from('notifications').select('id, user_id, company_id, type, title, message, link, emailed_at, pushed_at, company:companies(name)').eq('id', body.id).maybeSingle();
    if (error) throw error;
    if (!n || n.emailed_at || n.pushed_at) return json({ ok: true, skipped: true });
    const [{ data: member }, { data: email }, { data: wantsEmail }] = await Promise.all([
      db.from('company_members').select('role').eq('company_id', n.company_id).eq('user_id', n.user_id).maybeSingle(),
      db.rpc('notification_email', { p_user: n.user_id }),
      db.rpc('notification_wants_email', { p_type: n.type }),
    ]);
    const t = target(n.type, member?.role === 'owner', n.link);
    const company = (n.company as unknown as { name: string } | null)?.name ?? 'your company';
    const failed = (what: string) => (e: unknown) => { console.error(what, e); return false; };
    const [mailed, pushed] = await Promise.all([
      email && wantsEmail ? sendEmail(email as string, company, n, t).catch(failed('email')) : false,
      sendPush(n.user_id, n.company_id, keys, n, t.path, n.type === 'chat' ? n.link ?? undefined : undefined).catch(failed('push')),
    ]);
    const now = new Date().toISOString();
    if (mailed || pushed) await db.from('notifications').update({ ...(mailed ? { emailed_at: now } : {}), ...(pushed ? { pushed_at: now } : {}) }).eq('id', n.id);
    return json({ ok: true, mailed, pushed });
  } catch (e) {
    console.error(e);
    return json({ error: 'failed' }, 500);
  }
}
Deno.serve(handler);
