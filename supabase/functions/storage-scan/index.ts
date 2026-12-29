// VoltTracking — storage-scan edge function
//
// Storage -> "Add with photo": a photo of an item or a shelf -> list of what is on it. Owner only, any object.
// (Older app versions still call plan-ai "garage_scan", which knows only electrical materials.)
//
// Secrets: OPENAI_API_KEY; GARAGE_MODEL is optional and tried first.
// The demo limit (demo_ai_use) and the cost of client companies (ai_record) are shared with plan-ai.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const MODELS = [Deno.env.get('GARAGE_MODEL'), 'gpt-6.1-terra', 'gpt-5-mini', 'gpt-4.1-mini'].filter(Boolean) as string[];
/** US dollars per 1M tokens: input, cached input, output (same list as plan-ai). Unknown model = counted as an expensive one. */
const PRICES: [RegExp, number, number, number][] = [
  [/^gpt-6\.1-terra/, 1, 0.05, 5], [/^gpt-6-luna/, 0.1, 0.01, 0.5], [/^gpt-6(\.\d)?-sol/, 2, 0.1, 10], [/^gpt-5-nano/, 0.05, 0.005, 0.4], [/^gpt-5-mini/, 0.25, 0.025, 2], [/^gpt-4\.1-mini/, 0.4, 0.1, 1.6],
];

const PROMPT = `This photo was taken to add things to a contractor's storage. List every distinct product you can see.
Most photos show electrical materials or tools. If the photo shows something else, list the object it is about in the same way, whatever it is (e.g. Water bottle, Office chair, Phone charger): the list is empty only when no object can be recognized.
Do not list people, hands, walls, floors, or the shelf or table that things stand on.
Return ONLY JSON: {"items":[{"name":"short product name an electrician would search for, e.g. 12/2 MC cable, 3/4\\" EMT, 4\\" square box, 20A GFCI receptacle, Wago 221-413, Cordless drill","unit":"how it is counted, e.g. 250 ft roll, 10 ft stick, box of 25, each","count":number you can see (whole packages; estimate if partly hidden),"category":"Wire|Pipe|Fittings|Boxes|Devices|Tools|Other"}]}
Read labels for sizes and brands. Do not invent items you cannot see. Max 20 items.`;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const userClient = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u.user) return json({ error: 'Not signed in' }, 401);
    const admin = createClient(SB_URL, SB_SERVICE);

    const { company_id, image, image_mime } = await req.json();
    const { data: member } = await admin.from('company_members').select('role')
      .eq('company_id', company_id).eq('user_id', u.user.id).eq('status', 'active').maybeSingle();
    if (!member) return json({ error: 'Not a member of this company' }, 403);
    if (member.role !== 'owner') return json({ error: 'Only the owner can add to storage' }, 403);

    const data = String(image ?? '');
    const mime = String(image_mime ?? 'image/jpeg');
    if (data.length < 100) return json({ error: 'Add a photo' }, 400);
    if (data.length > 14_000_000) return json({ error: 'The photo is too big' }, 400);
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(mime)) return json({ error: 'Use a JPG or PNG photo' }, 400);
    if (!OPENAI_KEY) return json({ error: 'AI is not set up' }, 500);

    // null = the demo: 2 photo readings per visitor, and one small daily allowance for all visitors together.
    const { data: client, error: clientErr } = await admin.rpc('client_ai', { p_company: company_id });
    if (clientErr) throw clientErr;
    if (!client) {
      const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
      const net = ip ? toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SB_SERVICE.slice(-24)}${ip}`))) : '';  // the address itself is not kept
      const { data: ok, error } = await admin.rpc('demo_ai_use', { p_user: u.user.id, p_net: net, p_kind: 'scan' });
      if (ok === 'visitor') return json({ error: 'The demo has 2 photo readings per visitor and you used them. The free trial has more.' }, 429);
      if (error || ok !== 'ok') return json({ error: 'The demo has used its AI for today. Please try again tomorrow.' }, 429);
    }

    let lastErr = '';
    for (const model of MODELS) {
      const r = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model, input: [{ role: 'user', content: [{ type: 'input_image', image_url: `data:${mime};base64,${data}`, detail: 'high' }, { type: 'input_text', text: PROMPT }] }],
          text: { format: { type: 'json_object' } }, ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}),
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) {
        lastErr = out?.error?.message ?? `HTTP ${r.status}`;
        if (/model|not found|does not exist|access/i.test(lastErr)) continue;  // this model is not ours: try the next one
        break;
      }
      if (client && out.id && out.usage) {
        const [, pin, pcached, pout] = PRICES.find(([m]) => m.test(out.model ?? model)) ?? [null, 10, 1, 50];
        const { input_tokens = 0, output_tokens = 0, input_tokens_details } = out.usage;
        const cached = input_tokens_details?.cached_tokens ?? 0;
        const { error } = await admin.rpc('ai_record', { p_company: company_id, p_id: out.id, p_kind: 'scans', p_model: out.model ?? model, p_in: input_tokens, p_out: output_tokens, p_usd: ((input_tokens - cached) * pin + cached * pcached + output_tokens * pout) / 1_000_000 });
        if (error) console.error('ai_record', error.message);  // counting must never break the answer
      }
      // deno-lint-ignore no-explicit-any
      const text = typeof out.output_text === 'string' ? out.output_text : (out.output ?? []).flatMap((o: any) => o.content ?? []).filter((c: any) => c.type === 'output_text').map((c: any) => c.text).join('');
      let items: unknown;
      try { items = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? text).items; } catch { return json({ error: 'AI did not answer. Try again.' }, 502); }
      return json({ items: Array.isArray(items) ? items.slice(0, 20) : [] });
    }
    return json({ error: lastErr || 'AI did not answer' }, 502);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
