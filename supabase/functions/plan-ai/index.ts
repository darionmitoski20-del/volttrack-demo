// VoltTracking — plan-ai edge function
//
// Reads electrical drawing sets with AI.
//   action "start"     (owner)  : sends the plan PDF to the AI in the background and
//                                 stores a running report row (plan_ai_pages, page 0)
//   action "poll"      (member) : checks the background job and saves the finished report
//   action "ask"       (member) : asks a question about the plan (background)
//   action "poll_ask"  (member) : checks a question and saves the answer
//   action "parse_receipt" (member): reads a store receipt photo / PDF into material lines
//   action "assistant"     (member): Ask Volt assistant (company data + electrical help, read-only)
//   action "garage_scan"   (owner):  photo of a shelf -> list of materials;  "garage_ask" (member): "do we have …?"
//   action "vehicle_scan"  (member): reads a vehicle document, shop receipt, fuel receipt or odometer photo (cheap model)
//   no action, images  (owner)  : reads legend / schedule page images (returns JSON)
//
// Deploy via the Supabase Dashboard: Edge Functions -> plan-ai -> Code -> paste -> Deploy.
// "Verify JWT with legacy secret" must be OFF (this function checks the user itself).
//
// Secrets (Edge Functions -> Secrets), at least one key:
//   OPENAI_API_KEY      - platform.openai.com (runs in the background, best for big PDFs)
//   ANTHROPIC_API_KEY   - console.anthropic.com
//   AI_PROVIDER         - optional, "openai" or "anthropic" when both keys are set
//   OPENAI_MODEL        - optional, tried first
//   ANTHROPIC_MODEL     - optional, default claude-opus-5-5
//   PLAN_AI_DAILY       - optional, plan reports per company per 24 h (default 20)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { AsyncLocalStorage } from 'node:async_hooks';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const OPENAI_KEY = Deno.env.get('OPENAI_API_KEY') ?? '';
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? '';
const PROVIDER = Deno.env.get('AI_PROVIDER') ?? (OPENAI_KEY ? 'openai' : ANTHROPIC_KEY ? 'anthropic' : '');
// Strongest first; a model the account cannot use is skipped.
const OPENAI_MODELS = [Deno.env.get('OPENAI_MODEL'), 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.5', 'gpt-5', 'gpt-4.1']
  .filter(Boolean) as string[];
const CLAUDE_MODEL = Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-opus-5-5';
// Models the owner may pick when reading a plan (to compare quality and price).
const PICKABLE = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5-nano'];
const DAILY = Number(Deno.env.get('PLAN_AI_DAILY') ?? '20');
const DAILY_Q = 60;
// DEMO: each visitor may spend at most this many US dollars on Ask Volt (an estimate from the tokens used).
const DEMO_USER_BUDGET_USD = 1;
/** List prices in US dollars per 1M tokens: input, cached input, output (developers.openai.com pricing, checked Dec 2026). First match wins. */
const PRICES: [RegExp, number, number, number][] = [
  [/^gpt-6-astra/, 10, 1, 50], [/^gpt-6\.1-terra/, 1, 0.05, 5], [/^gpt-6-luna/, 0.1, 0.01, 0.5], [/^gpt-6(\.\d)?-sol/, 2, 0.1, 10], [/^gpt-5\.6/, 4, 0.4, 20],
  [/^gpt-5\.5/, 5, 0.5, 30], [/^gpt-5\.4-nano/, 0.2, 0.02, 1.25], [/^gpt-5\.4-mini/, 0.75, 0.075, 4.5], [/^gpt-5-nano/, 0.05, 0.005, 0.4], [/^gpt-5-mini/, 0.25, 0.025, 2], [/^gpt-5/, 1.25, 0.125, 10],
  [/^gpt-4\.1-nano/, 0.1, 0.025, 0.4], [/^gpt-4\.1-mini/, 0.4, 0.1, 1.6], [/^gpt-4\.1/, 2, 0.5, 8],
  // Claude is not switched on here; these are rough.
  [/haiku/, 1, 0.1, 5], [/sonnet/, 3, 0.3, 15], [/opus/, 5, 0.5, 25],
];
type Usage = { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } } | null | undefined;
function aiCost(model: string, usage: Usage): number {
  const [, pin, pcached, pout] = PRICES.find(([m]) => m.test(model)) ?? [null, 10, 1, 50];  // a model we do not know counts as an expensive one
  const cached = usage?.input_tokens_details?.cached_tokens ?? 0;
  return (((usage?.input_tokens ?? 0) - cached) * pin + cached * pcached + (usage?.output_tokens ?? 0) * pout) / 1_000_000;
}

// ---- what the AI costs, per company ---------------------------------------------------------
// Every AI answer for a client company goes through aiFetch, which saves its tokens and price (ai_record, migration 0074).
// The company belongs to the request, and requests run side by side, so it travels in an AsyncLocalStorage.
const meter = new AsyncLocalStorage<{ save?: (id: string, model: string, usage: Usage, share: number) => Promise<void> }>();
async function aiFetch(url: string, init?: RequestInit): Promise<Response> {
  const r = await fetch(url, init);
  const save = meter.getStore()?.save;
  if (!save || !r.ok) return r;
  try {
    const text = await r.clone().text();
    if (url.includes('/results') || url.includes('/batches/')) {
      for (const line of text.split('\n').filter((l) => l.includes('"succeeded"'))) {
        const m = JSON.parse(line)?.result?.message;
        if (m?.usage) await save(m.id, m.model, m.usage, 0.5);  // batches are half price
      }
    } else {
      const o = JSON.parse(text);
      if (o.id && o.usage && !['queued', 'in_progress'].includes(o.status)) await save(o.id, o.model ?? '', o.usage, 1);
    }
  } catch (e) { console.error('ai cost not saved', e); }  // counting must never break the answer
  return r;
}
const kindOf = (action: string) => ['start', 'poll'].includes(action) ? 'plans' : ['ask', 'poll_ask'].includes(action) ? 'questions' : action === 'assistant' ? 'ask_volt' : 'scans';

const MAX_PDF = 32 * 1024 * 1024; // OpenAI / Claude file limit

const REPORT_PROMPT = `You are a senior US electrical estimator working for an ELECTRICAL contractor. The attached file
(or text) is ONE construction drawing set. Read EVERY sheet. Electrical work is the priority and must be complete and exact;
other trades (mechanical, plumbing, etc.) are listed separately. Return ONLY a JSON object, in English, with exactly this shape
(use [] or null when something is not in the set; never invent data; prefix uncertain item names with "~"):

{
  "project": { "name": "", "address": "", "owner": "", "architect": "", "engineer": "", "issue_date": "" },
  "scope": "2-3 short sentences: the electrical work",
  "sheets": [ { "number": "E.2.0", "title": "", "discipline": "Electrical" } ],
  "electrical": {
    "floors": [ { "name": "First floor",
                  "totals": [ { "category": "Lighting | Switches & controls | Receptacles | Data & low voltage | Equipment & connections | Other",
                                "item": "short name, e.g. Duplex receptacle 20A TR", "count": 10 } ],
                  "rooms": [ { "room": "117 BOE Office", "items": [ { "item": "", "count": 1 } ] } ] } ],
    "lighting": [ { "type": "A", "description": "short", "manufacturer": "", "catalog": "", "watts": "", "mounting": "", "count": 0, "emergency_count": 0 } ],
    "panels": [ { "name": "", "status": "new | existing | modified", "voltage": "", "main": "", "location": "", "fed_from": "", "feeder": "",
                  "circuits": [ { "ckt": "", "description": "", "breaker": "", "wire": "" } ] } ],
    "materials": [ { "category": "Boxes | Plates | Devices | Fixtures | Wire | Conduit | Fittings | Breakers & panels | Supports | Other",
                     "item": "", "quantity": 0, "unit": "ea | ft", "basis": "short" } ],
    "demolition": [ "short" ],
    "install": [ { "symbol": "tag as drawn in the legend, e.g. GFI, S3, OS, A", "device": "short name, e.g. Duplex receptacle 20A TR",
                   "category": "Lighting | Switches & controls | Receptacles | Data & low voltage | Equipment & connections | Other",
                   "count": 0, "mount_height": "e.g. 18\" AFF, 48\" AFF to top of box, Ceiling; null when the drawings do not say",
                   "spec": "short: amps, TR/WR/GFCI, color, plate, box / mud ring, cover", "source": "where it was read, e.g. E-001 general note 1, legend, fixture schedule" } ],
    "general_notes": [ "each general / device note that gives a mounting height or a device spec, as written, with its sheet, e.g. E-001 #1: ALL RECEPTACLES 18\" AFF U.N.O." ]
  },
  "fire_alarm": { "summary": "", "floors": [ { "name": "", "devices": [ { "item": "", "count": 0 } ] } ], "notes": [ "short" ] },
  "other_trades": [ { "name": "Mechanical | Plumbing | Architectural | ...", "summary": "1-2 sentences",
                      "equipment": [ { "tag": "AC-1", "description": "", "location": "", "power": "what the electrician must provide, e.g. 30AS/15AT/2P disconnect, RLP-30,32; or 'not shown on E sheets'" } ],
                      "notes": [ "short" ] } ],
  "risks": [ "short" ],
  "rfi": [ "ready-to-send question" ],
  "changes": [ "short" ]
}

Rules: count only NEW electrical work shown on floor plans (not legends, schedules, existing-to-remain or demolition).
Count every floor separately and every room on it. Low voltage / data belongs to electrical and is as important as power:
read the low-voltage / communication / data / audio legend first and use it on every low-voltage plan (often E4.xx or T sheets).
Data outlets are often small triangles (hollow = data outlet, half-filled = telephone/wall data outlet) with a number next to
them = number of ports/cables; count every triangle and also sum the ports (put "ports: N" in the item name, e.g.
"Data outlet (18\" AFF) - 2 ports"). Also count WAP, PA speakers/clocks (SP), door holders (DH), panic buttons (EPB),
cameras, card readers, intercom, TV/AV outlets, floor boxes. Put all of them in the "Data & low voltage" category, per room. Mechanical and plumbing
equipment that needs power is listed under other_trades with what the electrician must provide; flag equipment on M/P sheets
that has no electrical connection on the E sheets. Keep texts short. Panels: every circuit in the schedules.
"install": one row per device type in the symbol legends (power, lighting, switches, low voltage, equipment), count = all new ones in the set.
Read mounting heights and specs ONLY from the legends, general notes, device notes, details and schedules (also heights written next to a symbol,
like "+44\"" or "48\" AFF"); when a type has a different height in some rooms (e.g. above counters) say it in mount_height. When the drawings
do not give a height, mount_height = null: never guess a standard height.`;

const IMAGE_PROMPT = `These images are tiles (left-to-right, top-to-bottom) of ONE sheet from a US electrical
construction drawing set. Read every legend, schedule and note on it and return ONLY a JSON object,
no other text, with this shape (use [] when a section is not on the sheet, never invent data):
{ "sheet": "", "legend": [ { "tag": "", "description": "" } ],
  "fixtures": [ { "type": "", "description": "", "manufacturer": "", "catalog": "", "lamp": "", "voltage": "", "watts": "", "mounting": "", "notes": "" } ],
  "panels": [ { "name": "", "voltage": "", "main": "", "location": "", "circuits": [ { "ckt": "", "description": "", "breaker": "" } ] } ],
  "notes": [ "" ] }`;

const INVITE_PROMPT = `Read this invitation to bid (email text) sent to an ELECTRICAL subcontractor in the US.
Return ONLY a JSON object, no other text, with exactly these keys (null when the email does not say it; never invent):
{ "name": "project name, short", "address": "project street address, city, state", "gc_name": "general contractor / company that sent the invite",
  "gc_contact": "contact person, email and/or phone of the GC estimator", "scope": "trade / divisions to bid, short (e.g. Div 26 Electrical + Div 27 Communications)",
  "due_at": "bid due date and time as ISO 8601 with the local US offset if known (e.g. 2026-12-04T14:00:00-05:00)",
  "walkthrough_at": "pre-bid meeting / walk-through date and time, ISO 8601 like due_at" }
If only a date is given, use 17:00 local time for due_at and 09:00 for walkthrough_at. A year that is missing is the next such date after today.`;

const PUNCH_PROMPT = `This is a PUNCH LIST (from a GC, architect or inspector) sent to an ELECTRICAL contractor in the US.
List every item the electrical contractor must fix: power, lighting, low voltage / data / AV / security, fire alarm, panels,
devices, cover plates, labels. Skip items that are clearly for other trades (paint, doors, ceilings, plumbing, HVAC, flooring);
when you are not sure, include it. Return ONLY this JSON object, no other text:
{ "items": [ {
  "text": "the item, short, as written (keep the room number in it)",
  "room": "room number or name exactly as written (e.g. \"214\", \"B105\", \"GYM\", \"CORRIDOR C2\"), or null",
  "floor": "floor / level as a number if said (\"2\"), or null",
  "device": one of "receptacle", "gfci", "data", "switch", "light", "exit", "emergency", "fire_alarm", "panel", "other", or null,
  "discipline": one of "power", "lighting", "low_voltage", "fire_alarm", "other"
} ] }
Keep the order of the list. One entry per item; split a line that names several rooms into one item per room.`;

const RECEIPT_PROMPT = `This is a store receipt or invoice (Home Depot, Lowe's, an electrical supply house, etc.) for materials bought by an
ELECTRICAL contractor in the US. Read every purchased line. Return ONLY this JSON object, no other text (null when not on the receipt; never invent):
{ "store": "store name and city/number if shown", "date": "YYYY-MM-DD", "receipt_no": "receipt / invoice / order number",
  "subtotal": 0, "tax": 0, "total": 0,
  "items": [ { "name": "clear product name: expand store abbreviations when sure (e.g. \"12-2 MC ALUM 250'\" -> \"MC cable 12/2 aluminum, 250 ft coil\")",
               "sku": "item / SKU / model number or null", "quantity": 1, "unit": one of "pcs", "ft", "box", "roll", "pack", "set",
               "unit_price": 0, "line_total": 0,
               "category": one of "Wire & cable", "Conduit", "Fittings", "Boxes", "Devices", "Lighting", "Breakers & panels", "Fasteners & supports", "Tools", "Other" } ] }
Rules: quantity = how many were bought (a coil or a box is 1 unless several); unit_price = price of one after any discount on that line;
a separate discount / coupon line is applied to the item above it, not listed as an item. Skip bag fees, card info, totals and return-policy text.
Numbers are plain numbers (no $).`;

const VEHICLE_PROMPTS: Record<string, string> = {
  document: `This is a US vehicle document photo (state registration card, insurance ID card, or inspection sticker / report). Return ONLY this JSON (null when not shown; never invent):
{ "type": "registration" | "insurance" | "inspection" | "other", "plate": "plate number", "vin": "VIN", "make_model": "e.g. Ford Transit 250", "year": 2021, "expires": "YYYY-MM-DD (the expiration / valid-through / policy end date)" }`,
  service: `These photos are from a vehicle service: a shop receipt / invoice and maybe a photo of the dashboard odometer. Return ONLY this JSON (null when not shown; never invent):
{ "shop": "shop name", "date": "YYYY-MM-DD", "work": "short summary of the work done, e.g. Oil change + filter, Brake pads front", "is_oil_change": true|false, "cost": total paid as a number, "odometer": miles as an integer (from the receipt or the odometer photo) }`,
  fuel: `This is a gas station receipt. Return ONLY this JSON (null when not shown; never invent):
{ "vendor": "station name", "date": "YYYY-MM-DD", "gallons": number, "price_per_gal": number, "total": total paid as a number }`,
  odometer: `This is a photo of a vehicle dashboard. Read the ODOMETER (total miles, not the trip meter). Return ONLY this JSON: { "odometer": integer or null }`,
};

const BEND_PROMPT = `An electrician describes a conduit bend (EMT, hand bender) in plain words, maybe in broken English or Macedonian.
Pick the bend and the numbers for a calculator. Return ONLY this JSON, no other text:
{ "type": "offset" | "stub" | "back2back" | "saddle3" | "saddle4",
  "size": "1/2\"" | "3/4\"" | "1\"" | "1-1/4\"",
  "angle": 10 | 22.5 | 30 | 45 | 60,
  "height": inches or null, "distance": inches or null, "width": inches or null, "length": inches or null,
  "summary": "one short sentence: what bend this is and why",
  "assumptions": [ "each thing you assumed, short" ],
  "question": "one short question if something needed is missing, else null" }
Pick the type like this:
- The pipe goes over/around something and then COMES BACK to the same line: a SADDLE. Round pipe in the way = saddle3; box, beam, duct, anything flat or wide = saddle4.
- The pipe moves to a NEW line and stays there (off the wall to a box, from one wall plane to another): offset, "height" = how far it moves.
Meaning: stub = 90 up the wall, "height" = stub height;
back2back = two 90s, "length" = outside to outside; saddle3 = cross a round pipe, "height" = its outside diameter, "distance" = to its center;
saddle4 = cross a wide obstacle, "height" = how high it sticks out, "width" = how wide; "distance" = from the end of the pipe to the obstacle.
All lengths in INCHES (5 feet = 60). Default size 3/4" and angle 30 (22.5 for offsets under 2"; 45 when the space is tight) when not said.
A standard 4" square box sticks out about 2-1/2" and is 4" wide - say so in assumptions when you use it. "Starts 5 feet from the end" means distance = 60.
Only ask a question when a needed number is truly missing (never ask about spacing between bends: the calculator works that out).
Example: "3/4 pipe on the wall, go around a 4 inch box that starts 5 feet from the end" ->
{"type":"saddle4","size":"3/4\"","angle":30,"height":2.5,"distance":60,"width":4,"length":null,"summary":"4-point saddle over the box and back to the wall","assumptions":["4\" square box sticks out 2-1/2\" and is 4\" wide"],"question":null}`;

const QA_PROMPT = `Answer the question about the attached electrical drawing set for an electrical contractor.
Be specific and short. Mention sheet numbers and rooms. If the drawings do not say, say so.
Answer in the same language as the question.`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function parseJson(answer: string): unknown {
  const m = answer.match(/\{[\s\S]*\}/);
  try {
    return JSON.parse(m ? m[0] : answer);
  } catch {
    return { scope: answer.slice(0, 4000) };
  }
}

function modelProblem(status: number, msg: string, code: string) {
  return status === 404 || code === 'model_not_found' ||
    (/model/i.test(msg) && /(not exist|not found|no access|do not have access|not available|unsupported|not supported)/i.test(msg));
}

// ---- OpenAI ------------------------------------------------------------------------

async function openaiUpload(blob: Blob, name: string): Promise<string> {
  const fd = new FormData();
  fd.append('purpose', 'user_data');
  fd.append('file', new File([blob], name, { type: 'application/pdf' }));
  const r = await fetch('https://api.openai.com/v1/files', { method: 'POST', headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: fd });
  const out = await r.json();
  if (!r.ok) throw new Error(`OpenAI file upload: ${out?.error?.message ?? r.status}`);
  return out.id;
}

// deno-lint-ignore no-explicit-any
async function openaiStart(content: any[], asJson: boolean, prefer?: string): Promise<{ id: string; model: string }> {
  let last = '';
  for (const model of prefer ? [prefer] : OPENAI_MODELS) {
    const body: Record<string, unknown> = {
      model,
      background: true,
      input: [{ role: 'user', content }],
      max_output_tokens: 60000,
    };
    if (asJson) body.text = { format: { type: 'json_object' } };
    const r = await aiFetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const out = await r.json();
    if (r.ok) return { id: out.id, model };
    last = out?.error?.message ?? `status ${r.status}`;
    if (!modelProblem(r.status, last, String(out?.error?.code ?? ''))) break;
  }
  throw new Error(`OpenAI: ${last}`);
}

// deno-lint-ignore no-explicit-any
async function openaiGet(id: string): Promise<any> {
  const r = await aiFetch(`https://api.openai.com/v1/responses/${id}`, { headers: { Authorization: `Bearer ${OPENAI_KEY}` } });
  const out = await r.json();
  if (!r.ok) throw new Error(`OpenAI: ${out?.error?.message ?? r.status}`);
  return out;
}

// deno-lint-ignore no-explicit-any
function openaiText(out: any): string {
  if (typeof out.output_text === 'string') return out.output_text;
  // deno-lint-ignore no-explicit-any
  return (out.output ?? []).flatMap((o: any) => o.content ?? []).filter((c: any) => c.type === 'output_text').map((c: any) => c.text).join('');
}

// ---- Claude (answers right away) ----------------------------------------------------

// deno-lint-ignore no-explicit-any
async function claude(content: any[], maxTokens: number): Promise<string> {
  const r = await aiFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: maxTokens, messages: [{ role: 'user', content }] }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(`Claude: ${out?.error?.message ?? r.status}`);
  // deno-lint-ignore no-explicit-any
  return (out.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
}

// Claude in the background: a one-request Message Batch (no time limit, half price).
// deno-lint-ignore no-explicit-any
async function claudeBatchStart(model: string, content: any[], maxTokens: number): Promise<string> {
  const r = await fetch('https://api.anthropic.com/v1/messages/batches', {
    method: 'POST',
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ requests: [{ custom_id: 'plan', params: { model, max_tokens: maxTokens, messages: [{ role: 'user', content }] } }] }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(`Claude: ${out?.error?.message ?? r.status}`);
  return out.id;
}

/** null while running; text when done; throws when the request failed. */
async function claudeBatchGet(id: string): Promise<string | null> {
  const h = { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' };
  const r = await fetch(`https://api.anthropic.com/v1/messages/batches/${id}`, { headers: h });
  const out = await r.json();
  if (!r.ok) throw new Error(`Claude: ${out?.error?.message ?? r.status}`);
  if (out.processing_status !== 'ended') return null;
  const res = await aiFetch(out.results_url, { headers: h });
  const lines = (await res.text()).split('\n').filter(Boolean);
  for (const line of lines) {
    const item = JSON.parse(line);
    if (item.result?.type === 'succeeded') {
      // deno-lint-ignore no-explicit-any
      return (item.result.message?.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('');
    }
    throw new Error(`Claude: ${item.result?.error?.error?.message ?? item.result?.error?.message ?? item.result?.type ?? 'failed'}`);
  }
  throw new Error('Claude: empty result');
}

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join('');

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}


/** The punch list file as something the AI can read: a PDF, an image or text. A saved email (.eml) gives its PDF attachment or its text. */
async function punchContent(blob: Blob, name: string, type: string): Promise<{ kind: 'pdf' | 'image' | 'text'; data: string; mime: string } | { error: string }> {
  const lower = name.toLowerCase();
  const buf = await blob.arrayBuffer();
  if (type === 'application/pdf' || lower.endsWith('.pdf')) return { kind: 'pdf', data: toBase64(buf), mime: 'application/pdf' };
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/.test(lower)) {
    const mime = type.startsWith('image/') ? type : lower.endsWith('.png') ? 'image/png' : lower.endsWith('.webp') ? 'image/webp' : lower.endsWith('.gif') ? 'image/gif' : 'image/jpeg';
    return { kind: 'image', data: toBase64(buf), mime };
  }
  if (lower.endsWith('.msg')) return { error: 'Outlook .msg files can not be read. Save the email as PDF (Print → Save as PDF) or attach the PDF from it.' };
  if (/\.(docx?|xlsx?)$/.test(lower)) return { error: 'Word / Excel files can not be read here. Save it as PDF and upload that.' };
  const raw = new TextDecoder().decode(buf);
  if (lower.endsWith('.eml') || /^(received|from|subject|mime-version):/im.test(raw.slice(0, 2000))) {
    // a PDF attachment in the email wins
    const pdf = raw.match(/content-type:\s*application\/pdf[\s\S]*?\r?\n\r?\n([A-Za-z0-9+\/=\r\n]{200,})/i);
    if (pdf) return { kind: 'pdf', data: pdf[1].replace(/\s+/g, ''), mime: 'application/pdf' };
    const img = raw.match(/content-type:\s*(image\/(?:png|jpe?g))[\s\S]*?\r?\n\r?\n([A-Za-z0-9+\/=\r\n]{2000,})/i);
    const plain = raw.match(/content-type:\s*text\/plain[^\n]*\n(?:[^\n]+\n)*?\r?\n([\s\S]*?)(?:\r?\n--[^\n]+|$)/i);
    let text = plain ? plain[1] : raw;
    if (/content-transfer-encoding:\s*base64/i.test(plain?.[0] ?? '')) { try { text = atob(text.replace(/\s+/g, '')); } catch { /* keep */ } }
    text = text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/<[^>]+>/g, ' ');
    if (text.trim().length < 40 && img) return { kind: 'image', data: img[2].replace(/\s+/g, ''), mime: img[1] };
    return { kind: 'text', data: text.slice(0, 60000), mime: 'text/plain' };
  }
  return { kind: 'text', data: raw.slice(0, 60000), mime: 'text/plain' };
}

// ---- Ask Volt: electrical calculators (the model calls these; it never does the math itself) ----

const AWG = ['14', '12', '10', '8', '6', '4', '3', '2', '1', '1/0', '2/0', '3/0', '4/0'];
// NEC Chapter 9 Table 8, DC resistance, ohm per 1000 ft (uncoated copper / aluminum)
const R_CU: Record<string, number> = { '14': 3.07, '12': 1.93, '10': 1.21, '8': 0.764, '6': 0.491, '4': 0.308, '3': 0.245, '2': 0.194, '1': 0.154, '1/0': 0.122, '2/0': 0.0967, '3/0': 0.0766, '4/0': 0.0608 };
const R_AL: Record<string, number> = { '12': 3.18, '10': 2.0, '8': 1.26, '6': 0.808, '4': 0.508, '3': 0.403, '2': 0.319, '1': 0.253, '1/0': 0.201, '2/0': 0.159, '3/0': 0.126, '4/0': 0.1 };
// 75°C ampacity (Table 310.16), with the small-conductor limits of 240.4(D)
const AMP_CU: Record<string, number> = { '14': 15, '12': 20, '10': 30, '8': 50, '6': 65, '4': 85, '3': 100, '2': 115, '1': 130, '1/0': 150, '2/0': 175, '3/0': 200, '4/0': 230 };
const AMP_AL: Record<string, number> = { '12': 15, '10': 25, '8': 40, '6': 50, '4': 65, '3': 75, '2': 90, '1': 100, '1/0': 120, '2/0': 135, '3/0': 155, '4/0': 180 };
// Chapter 9 Table 5, THHN/THWN-2 area in sq in
const THHN: Record<string, number> = { '14': 0.0097, '12': 0.0133, '10': 0.0211, '8': 0.0366, '6': 0.0507, '4': 0.0824, '3': 0.0973, '2': 0.1158, '1': 0.1562, '1/0': 0.1855, '2/0': 0.2223, '3/0': 0.2679, '4/0': 0.3237 };
// Chapter 9 Table 4, total internal area (100%) in sq in
const RACEWAY: Record<string, Record<string, number>> = {
  EMT: { '1/2': 0.304, '3/4': 0.533, '1': 0.864, '1-1/4': 1.496, '1-1/2': 2.036, '2': 3.356, '2-1/2': 5.858, '3': 8.846, '4': 14.753 },
  PVC40: { '1/2': 0.285, '3/4': 0.508, '1': 0.832, '1-1/4': 1.453, '1-1/2': 1.986, '2': 3.291, '2-1/2': 4.695, '3': 7.268, '4': 12.554 },
};
const TRADE = ['1/2', '3/4', '1', '1-1/4', '1-1/2', '2', '2-1/2', '3', '4'];
// 314.16(B) volume allowance per conductor, cu in
const BOX_VOL: Record<string, number> = { '18': 1.5, '16': 1.75, '14': 2.0, '12': 2.25, '10': 2.5, '8': 3.0, '6': 5.0 };
const BREAKERS = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600];

const normAwg = (s: unknown) => String(s ?? '').toLowerCase().replace(/awg|#|\s|copper|cu|thhn/g, '').replace(/^0$/, '1/0').replace(/^00$/, '2/0').replace(/^000$/, '3/0').replace(/^0000$/, '4/0');
const normTrade = (s: unknown) => String(s ?? '').replace(/["\s]|inch|in\b/gi, '').replace(/^1\.25$/, '1-1/4').replace(/^1\.5$/, '1-1/2').replace(/^2\.5$/, '2-1/2').replace(/^0?\.5$/, '1/2').replace(/^0?\.75$/, '3/4').replace(/^1 1\//, '1-1/');
const deratePct = (n: number) => (n <= 3 ? 100 : n <= 6 ? 80 : n <= 9 ? 70 : n <= 20 ? 50 : n <= 30 ? 45 : n <= 40 ? 40 : 35);

// deno-lint-ignore no-explicit-any
function calcVoltageDrop(a: any) {
  const amps = Number(a.amps), len = Number(a.length_ft), volts = Number(a.volts ?? 120);
  const phase = Number(a.phase ?? 1) === 3 ? 3 : 1;
  const al = /al/i.test(String(a.material ?? 'cu'));
  const maxPct = Number(a.max_percent ?? 3);
  if (!(amps > 0 && len > 0 && volts > 0)) return { error: 'Need amps, one-way length in feet and voltage.' };
  const R = al ? R_AL : R_CU, AMP = al ? AMP_AL : AMP_CU;
  const k = phase === 3 ? Math.sqrt(3) : 2;
  const rows = AWG.filter((w) => R[w] != null).map((w) => {
    const vd = (k * len * amps * R[w]!) / 1000;
    return { wire: `#${w} ${al ? 'AL' : 'CU'}`, volts_drop: +vd.toFixed(2), percent: +((vd / volts) * 100).toFixed(2), ampacity_75C: AMP[w]!, ampacity_ok: AMP[w]! >= amps };
  });
  const best = rows.find((r) => r.ampacity_ok && r.percent <= maxPct);
  const asked = a.wire ? rows.find((r) => r.wire.startsWith(`#${normAwg(a.wire)} `)) ?? null : null;
  return {
    inputs: { amps, length_ft_one_way: len, volts, phase, material: al ? 'aluminum' : 'copper', max_percent: maxPct },
    recommended: best?.wire ?? 'larger than 4/0 or parallel runs — ask the foreman',
    asked_wire: asked, table: rows.slice(0, 8),
    note: 'Resistance from NEC Ch.9 Table 8, ampacity 75°C Table 310.16 with 240.4(D). 3% branch / 5% total is the NEC informational note target.',
  };
}

// deno-lint-ignore no-explicit-any
function calcConduitFill(a: any) {
  const type = /pvc/i.test(String(a.conduit_type ?? 'EMT')) ? 'PVC40' : 'EMT';
  const size = normTrade(a.trade_size ?? '3/4');
  const area = RACEWAY[type]![size];
  if (!area) return { error: `Unknown ${type} size ${a.trade_size}. Sizes: ${TRADE.join(', ')}` };
  // deno-lint-ignore no-explicit-any
  const wires: { size: string; count: number }[] = (Array.isArray(a.wires) ? a.wires : []).map((w: any) => ({ size: normAwg(w.size), count: Math.max(0, Math.round(Number(w.count) || 0)) })).filter((w: { size: string; count: number }) => THHN[w.size] && w.count > 0);
  if (!wires.length && a.wire_size) {
    const w = normAwg(a.wire_size);
    if (!THHN[w]) return { error: `Unknown wire size ${a.wire_size}` };
    const max40 = Math.floor((area * 0.4) / THHN[w]!);
    return { conduit: `${size}" ${type}`, wire: `#${w} THHN`, max_wires: max40, fill_rule: '40% for 3 or more wires (Ch.9 Table 1)', derating_if_all_current_carrying: `${deratePct(max40)}%` };
  }
  if (!wires.length) return { error: 'Give the wires (size and count) or one wire size.' };
  const n = wires.reduce((s, w) => s + w.count, 0);
  const used = wires.reduce((s, w) => s + w.count * THHN[w.size]!, 0);
  const limit = n === 1 ? 0.53 : n === 2 ? 0.31 : 0.4;
  return {
    conduit: `${size}" ${type}`, wires: wires.map((w) => `${w.count} × #${w.size} THHN`).join(', '),
    fill_percent: +((used / area) * 100).toFixed(1), allowed_percent: limit * 100, ok: used <= area * limit,
    smallest_ok: TRADE.find((t) => RACEWAY[type]![t] != null && used <= RACEWAY[type]![t]! * limit) ?? 'over 4"',
    derating_if_all_current_carrying: `${deratePct(n)}%`,
  };
}

// deno-lint-ignore no-explicit-any
function calcBoxFill(a: any) {
  // deno-lint-ignore no-explicit-any
  const cond: { size: string; count: number }[] = (Array.isArray(a.conductors) ? a.conductors : []).map((c: any) => ({ size: normAwg(c.size), count: Math.max(0, Math.round(Number(c.count) || 0)) })).filter((c: { size: string }) => BOX_VOL[c.size]);
  if (!cond.length) return { error: 'Give the insulated conductors entering the box (size and count).' };
  const largest = cond.reduce((m, c) => (BOX_VOL[c.size]! > BOX_VOL[m]! ? c.size : m), cond[0]!.size);
  const lines: string[] = [];
  let vol = 0;
  for (const c of cond) { vol += c.count * BOX_VOL[c.size]!; lines.push(`${c.count} × #${c.size} = ${(c.count * BOX_VOL[c.size]!).toFixed(2)}`); }
  const devices = Math.max(0, Math.round(Number(a.devices) || 0));
  if (devices) { vol += devices * 2 * BOX_VOL[largest]!; lines.push(`${devices} device yoke(s) × 2 × ${BOX_VOL[largest]} = ${(devices * 2 * BOX_VOL[largest]!).toFixed(2)}`); }
  if (a.has_ground !== false) { const g = BOX_VOL[normAwg(a.ground_size ?? largest)] ?? BOX_VOL[largest]!; vol += g; lines.push(`all grounds = ${g}`); }
  if (a.internal_clamps) { vol += BOX_VOL[largest]!; lines.push(`internal clamps = ${BOX_VOL[largest]}`); }
  const fit = Math.max(0, Math.round(Number(a.fixture_studs) || 0));
  if (fit) { vol += fit * BOX_VOL[largest]!; lines.push(`${fit} fixture stud/hickey = ${(fit * BOX_VOL[largest]!).toFixed(2)}`); }
  const box = Number(a.box_volume_in3);
  return { required_in3: +vol.toFixed(2), breakdown: lines, box_in3: box > 0 ? box : null, ok: box > 0 ? box >= vol : null, rule: 'NEC 314.16(B)' };
}

// deno-lint-ignore no-explicit-any
function calcPanelLoad(a: any) {
  // deno-lint-ignore no-explicit-any
  const loads: { name: string; va: number; continuous: boolean }[] = (Array.isArray(a.loads) ? a.loads : []).map((l: any) => ({ name: String(l.name ?? 'load'), va: Number(l.va) || (Number(l.amps) || 0) * (Number(l.volts) || Number(a.volts) || 120), continuous: !!l.continuous })).filter((l: { va: number }) => l.va > 0);
  if (!loads.length) return { error: 'Give the loads (VA or amps each, and which are continuous).' };
  const volts = Number(a.volts ?? 240), phase = Number(a.phase ?? 1) === 3 ? 3 : 1;
  const total = loads.reduce((s, l) => s + l.va, 0);
  const design = loads.reduce((s, l) => s + l.va * (l.continuous ? 1.25 : 1), 0);
  const amps = phase === 3 ? design / (volts * Math.sqrt(3)) : design / volts;
  return {
    total_va: Math.round(total), design_va_with_125pct_continuous: Math.round(design), volts, phase, amps: +amps.toFixed(1),
    next_standard_breaker: BREAKERS.find((b) => b >= amps) ?? 'over 600A',
    note: 'Simple sum with 125% on continuous loads. A full service calc (Article 220 demand factors) can come out lower.',
  };
}

const ASK_TOOLS = [
  { type: 'function', name: 'voltage_drop', description: 'Wire size and voltage drop for a circuit. Use for any "what wire size", "voltage drop", "how far can I run" question.',
    parameters: { type: 'object', properties: { amps: { type: 'number', description: 'load amps' }, length_ft: { type: 'number', description: 'one-way length in feet' }, volts: { type: 'number' }, phase: { type: 'number', enum: [1, 3] }, material: { type: 'string', enum: ['cu', 'al'] }, wire: { type: 'string', description: 'wire size the user asked about, e.g. 12' }, max_percent: { type: 'number' } }, required: ['amps', 'length_ft', 'volts'] } },
  { type: 'function', name: 'conduit_fill', description: 'How many THHN wires fit in EMT or PVC conduit, or the fill % of a given set of wires.',
    parameters: { type: 'object', properties: { conduit_type: { type: 'string', enum: ['EMT', 'PVC40'] }, trade_size: { type: 'string', description: 'e.g. 3/4' }, wire_size: { type: 'string', description: 'one wire size to get the max count' }, wires: { type: 'array', items: { type: 'object', properties: { size: { type: 'string' }, count: { type: 'number' } } } } }, required: ['trade_size'] } },
  { type: 'function', name: 'box_fill', description: 'Box fill: required cubic inches for a device box.',
    parameters: { type: 'object', properties: { conductors: { type: 'array', items: { type: 'object', properties: { size: { type: 'string' }, count: { type: 'number' } } } }, devices: { type: 'number' }, has_ground: { type: 'boolean' }, ground_size: { type: 'string' }, internal_clamps: { type: 'boolean' }, fixture_studs: { type: 'number' }, box_volume_in3: { type: 'number' } }, required: ['conductors'] } },
  { type: 'function', name: 'panel_load', description: 'Simple panel / feeder load: total VA, amps and next standard breaker size.',
    parameters: { type: 'object', properties: { loads: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, va: { type: 'number' }, amps: { type: 'number' }, volts: { type: 'number' }, continuous: { type: 'boolean' } } } }, volts: { type: 'number' }, phase: { type: 'number', enum: [1, 3] } }, required: ['loads'] } },
];

// deno-lint-ignore no-explicit-any
function runAskTool(name: string, args: any): unknown {
  try {
    if (name === 'voltage_drop') return calcVoltageDrop(args);
    if (name === 'conduit_fill') return calcConduitFill(args);
    if (name === 'box_fill') return calcBoxFill(args);
    if (name === 'panel_load') return calcPanelLoad(args);
    return { error: 'unknown tool' };
  } catch (e) { return { error: String(e) }; }
}

// ---- Ask Volt: what the assistant may see ----

const fmtMin = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const dayKey = (d: Date, tz: string) => d.toLocaleDateString('en-CA', { timeZone: tz });
function weekStartKey(today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
const addDays = (key: string, n: number) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// deno-lint-ignore no-explicit-any
const minutesOf = (e: any, now: number) => Math.max(0, ((e.clock_out ? Date.parse(e.clock_out) : now) - Date.parse(e.clock_in)) / 60000);

// deno-lint-ignore no-explicit-any
function installSummary(result: any, cap = 2500): string {
  const el = result?.electrical ?? result ?? {};
  // deno-lint-ignore no-explicit-any
  const rows = (Array.isArray(el.install) ? el.install : []).map((r: any) => `${r.device ?? r.symbol ?? '?'}: ${r.mount_height ?? 'height not on plan'}${r.spec ? ` · ${r.spec}` : ''}${r.count ? ` · ${r.count} pcs` : ''}`);
  const notes = (Array.isArray(el.general_notes) ? el.general_notes : []).slice(0, 12).map((n: unknown) => `note: ${String(n)}`);
  return [...rows, ...notes].join('\n').slice(0, cap);
}

/** Bids comes only with the Business plan, and the owner can turn it off in Settings. */
// deno-lint-ignore no-explicit-any
async function bidsIncluded(admin: any, companyId: string): Promise<boolean> {
  const [{ data: b }, { data: c }] = await Promise.all([
    admin.from('company_billing').select('plan, status').eq('company_id', companyId).maybeSingle(),
    admin.from('companies').select('bids_enabled').eq('id', companyId).maybeSingle(),
  ]);
  return b?.plan === 'business' && ['active', 'trialing', 'past_due'].includes(b.status) && c?.bids_enabled !== false;
}

// deno-lint-ignore no-explicit-any
async function askContext(admin: any, companyId: string, userId: string, isOwner: boolean, tz: string): Promise<string> {
  const now = Date.now();
  const today = dayKey(new Date(), tz);
  const wk = weekStartKey(today);
  const lastWk = addDays(wk, -7);
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthStart = (() => { const d = new Date(`${monthStart}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
  const since = new Date(`${lastMonthStart}T00:00:00Z`).getTime() - 86400000;
  const out: string[] = [`Today: ${today} (${new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: tz })}). Week starts Monday ${wk}.`];

  const [{ data: sites }, { data: members }] = await Promise.all([
    admin.from('job_sites').select('id, name, status, address, client_name, budget_amount, start_date, end_date').eq('company_id', companyId),
    admin.from('company_members').select('user_id, role, status, profile:profiles(full_name)').eq('company_id', companyId).eq('status', 'active'),
  ]);
  // deno-lint-ignore no-explicit-any
  const siteName = new Map<string, string>((sites ?? []).map((s: any) => [s.id, s.name]));
  // deno-lint-ignore no-explicit-any
  const person = new Map<string, string>((members ?? []).map((m: any) => [m.user_id, m.profile?.full_name ?? 'Unknown']));

  let mySites: string[] = [];
  if (!isOwner) {
    const [{ data: asg }, { data: openE }] = await Promise.all([
      admin.from('job_site_assignments').select('job_site_id').eq('company_id', companyId).eq('employee_id', userId),
      admin.from('time_entries').select('job_site_id').eq('company_id', companyId).eq('employee_id', userId).is('clock_out', null),
    ]);
    // deno-lint-ignore no-explicit-any
    mySites = [...new Set([...(asg ?? []).map((a: any) => a.job_site_id), ...(openE ?? []).map((e: any) => e.job_site_id)])];
  }
  // deno-lint-ignore no-explicit-any
  const visibleSites = (sites ?? []).filter((s: any) => isOwner || mySites.includes(s.id));
  const siteIds = visibleSites.map((s: { id: string }) => s.id);

  // ---- hours
  let te = admin.from('time_entries').select('employee_id, job_site_id, clock_in, clock_out').eq('company_id', companyId).gte('clock_in', new Date(since).toISOString()).limit(8000);
  if (!isOwner) te = te.eq('employee_id', userId);
  const { data: entries } = await te;
  const { data: rates } = isOwner ? await admin.from('employee_rates').select('user_id, hourly_rate').eq('company_id', companyId) : { data: [] };
  // deno-lint-ignore no-explicit-any
  const rate = new Map<string, number>((rates ?? []).map((r: any) => [r.user_id, Number(r.hourly_rate)]));
  type Agg = { week: number; last: number; month: number; lastMonth: number; today: number; days: number[] };
  const per = new Map<string, Agg>();
  const perSite = new Map<string, { week: number; month: number; lastMonth: number; laborMonth: number; laborLastMonth: number }>();
  const onClock: string[] = [];
  for (const e of entries ?? []) {
    const day = dayKey(new Date(e.clock_in), tz);
    const m = minutesOf(e, now);
    const a = per.get(e.employee_id) ?? { week: 0, last: 0, month: 0, lastMonth: 0, today: 0, days: [0, 0, 0, 0, 0, 0, 0] };
    const s = perSite.get(e.job_site_id) ?? { week: 0, month: 0, lastMonth: 0, laborMonth: 0, laborLastMonth: 0 };
    const cost = (m / 60) * (rate.get(e.employee_id) ?? 0);
    if (day >= wk) { a.week += m; s.week += m; const i = Math.round((Date.parse(day) - Date.parse(wk)) / 86400000); if (i >= 0 && i < 7) a.days[i]! += m; }
    else if (day >= lastWk) a.last += m;
    if (day >= monthStart) { a.month += m; s.month += m; s.laborMonth += cost; }
    else if (day >= lastMonthStart) { a.lastMonth += m; s.lastMonth += m; s.laborLastMonth += cost; }
    if (day === today) a.today += m;
    if (!e.clock_out) onClock.push(`${person.get(e.employee_id) ?? '?'} at ${siteName.get(e.job_site_id) ?? '?'} since ${new Date(e.clock_in).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz })}`);
    per.set(e.employee_id, a); perSite.set(e.job_site_id, s);
  }
  const D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  if (isOwner) {
    out.push('\nHOURS per employee (this week | last week | this month | last month; overtime over 40h/week):');
    for (const [uid, name] of person) {
      const a = per.get(uid);
      if (!a) { out.push(`- ${name}: no hours`); continue; }
      out.push(`- ${name}: ${fmtMin(a.week)} | ${fmtMin(a.last)} | ${fmtMin(a.month)} | ${fmtMin(a.lastMonth)}${a.week > 2400 ? ` · OT ${fmtMin(a.week - 2400)}` : ''}${rate.get(uid) ? ` · rate $${rate.get(uid)}/h` : ''}`);
    }
    out.push(`On the clock now: ${onClock.join('; ') || 'nobody'}`);
  } else {
    const a = per.get(userId) ?? { week: 0, last: 0, month: 0, lastMonth: 0, today: 0, days: [0, 0, 0, 0, 0, 0, 0] };
    out.push(`\nMY HOURS: today ${fmtMin(a.today)}, this week ${fmtMin(a.week)} (${a.days.map((m, i) => `${D[i]} ${fmtMin(m)}`).join(', ')}), last week ${fmtMin(a.last)}, this month ${fmtMin(a.month)}, last month ${fmtMin(a.lastMonth)}.${onClock.length ? ` Clocked in now: ${onClock[0]}.` : ' Not clocked in now.'}`);
  }

  // ---- materials
  const { data: mats } = await admin.from('materials').select('job_site_id, name, quantity, unit, price, description, created_at').eq('company_id', companyId).gte('created_at', new Date(since).toISOString()).order('created_at', { ascending: false }).limit(1500);
  const matSite = new Map<string, { month: number; lastMonth: number; receipts: Set<string> }>();
  for (const m of mats ?? []) {
    const day = dayKey(new Date(m.created_at), tz);
    const v = (Number(m.price) || 0) * (Number(m.quantity) || 1);
    const s = matSite.get(m.job_site_id) ?? { month: 0, lastMonth: 0, receipts: new Set<string>() };
    if (day >= monthStart) s.month += v; else if (day >= lastMonthStart) s.lastMonth += v;
    matSite.set(m.job_site_id, s);
  }
  const seen = new Set<string>();
  const priceLines: string[] = [];
  for (const m of mats ?? []) {
    const key = String(m.name).toLowerCase();
    if (seen.has(key) || m.price == null) continue;
    seen.add(key);
    priceLines.push(`- ${m.name}: $${Number(m.price).toFixed(2)}/${m.unit} · ${dayKey(new Date(m.created_at), tz)} · ${siteName.get(m.job_site_id) ?? ''}${m.description ? ` · ${String(m.description).slice(0, 60)}` : ''}`);
    if (priceLines.length >= 120) break;
  }

  // ---- job sites
  out.push(`\nJOB SITES${isOwner ? '' : ' (only the ones I am on)'}:`);
  // deno-lint-ignore no-explicit-any
  for (const s of visibleSites as any[]) {
    const h = perSite.get(s.id); const mt = matSite.get(s.id);
    const base = `- ${s.name} [${s.status}]${s.address ? ` · ${s.address}` : ''}${s.client_name ? ` · client ${s.client_name}` : ''} · link /${isOwner ? 'app' : 'me'}/job-sites${isOwner ? `/${s.id}` : ''}`;
    out.push(isOwner
      ? `${base} · hours this week ${fmtMin(h?.week ?? 0)}, this month ${fmtMin(h?.month ?? 0)}, last month ${fmtMin(h?.lastMonth ?? 0)} · labor this month $${Math.round(h?.laborMonth ?? 0)}, last month $${Math.round(h?.laborLastMonth ?? 0)} · material this month $${Math.round(mt?.month ?? 0)}, last month $${Math.round(mt?.lastMonth ?? 0)}${s.budget_amount ? ` · budget $${s.budget_amount}` : ''}`
      : base);
  }

  // ---- punch, inspections
  if (siteIds.length) {
    const [{ data: punch }, { data: insp }] = await Promise.all([
      admin.from('plan_issues').select('job_site_id, sheet, note, status, created_at, fixed_at').eq('company_id', companyId).in('job_site_id', siteIds).order('created_at', { ascending: false }).limit(400),
      admin.from('inspections').select('job_site_id, type, inspection_date, inspection_time, inspector, status').eq('company_id', companyId).in('job_site_id', siteIds).gte('inspection_date', addDays(today, -14)).order('inspection_date').limit(60),
    ]);
    // deno-lint-ignore no-explicit-any
    const open = (punch ?? []).filter((p: any) => p.status !== 'fixed');
    // deno-lint-ignore no-explicit-any
    const fixedWeek = (punch ?? []).filter((p: any) => p.status === 'fixed' && p.fixed_at && dayKey(new Date(p.fixed_at), tz) >= wk).length;
    out.push(`\nPUNCH: ${open.length} open, ${fixedWeek} fixed this week.`);
    for (const p of open.slice(0, 40)) out.push(`- ${siteName.get(p.job_site_id)} · sheet ${p.sheet} · ${p.note ?? '(no note)'} · open ${Math.round((now - Date.parse(p.created_at)) / 86400000)} days`);
    out.push(`\nINSPECTIONS (from 2 weeks ago on):`);
    for (const i of insp ?? []) out.push(`- ${i.inspection_date}${i.inspection_time ? ` ${String(i.inspection_time).slice(0, 5)}` : ''} · ${i.type} · ${siteName.get(i.job_site_id)} · ${i.status}${i.inspector ? ` · ${i.inspector}` : ''}`);
    if (!(insp ?? []).length) out.push('- none');

    // ---- plans (what to install / heights / general notes) from the latest finished AI reading of each site
    const { data: vers } = await admin.from('plan_versions').select('id, job_site_id, n').eq('company_id', companyId).in('job_site_id', siteIds).order('n', { ascending: false });
    const latest = new Map<string, string>();
    // deno-lint-ignore no-explicit-any
    for (const v of (vers ?? []) as any[]) if (!latest.has(v.job_site_id)) latest.set(v.job_site_id, v.id);
    if (latest.size) {
      const { data: reps } = await admin.from('plan_ai_pages').select('version_id, job_site_id, result').in('version_id', [...latest.values()]).eq('page', 0).eq('status', 'done');
      let budget = 9000;
      for (const r of reps ?? []) {
        const txt = installSummary(r.result, Math.min(3000, budget));
        if (!txt) continue;
        out.push(`\nPLAN for ${siteName.get(r.job_site_id)} (from the AI plan reading):\n${txt}`);
        budget -= txt.length;
        if (budget < 500) break;
      }
    }
  }

  // ---- owner only: bids (Business plan), timesheets, vehicles
  if (isOwner) {
    const hasBids = await bidsIncluded(admin, companyId);
    const [{ data: bids }, { data: ts }, { data: vans }, { data: vIssues }] = await Promise.all([
      admin.from('bids').select('job_site_id, gc_name, status, due_at, walkthrough_at, amount').eq('company_id', companyId).in('status', ['invited', 'estimating', 'submitted']).limit(40),
      admin.from('timesheets').select('employee_id, week_start, status').eq('company_id', companyId).eq('status', 'submitted').limit(40),
      admin.from('vehicles').select('id, name, plate, driver_id, reg_expires, ins_expires, insp_expires').eq('company_id', companyId),
      admin.from('vehicle_issues').select('vehicle_id, note, created_at').eq('company_id', companyId).eq('status', 'open'),
    ]);
    if (hasBids) out.push('\nBIDS open:');
    for (const b of hasBids ? bids ?? [] : []) out.push(`- ${siteName.get(b.job_site_id)} · ${b.status}${b.gc_name ? ` · GC ${b.gc_name}` : ''}${b.due_at ? ` · due ${dayKey(new Date(b.due_at), tz)}` : ''}${b.walkthrough_at ? ` · walkthrough ${dayKey(new Date(b.walkthrough_at), tz)}` : ''}${b.amount ? ` · $${b.amount}` : ''}`);
    if (hasBids && !(bids ?? []).length) out.push('- none');
    // deno-lint-ignore no-explicit-any
    out.push(`\nTIMESHEETS waiting for approval: ${(ts ?? []).map((t: any) => `${person.get(t.employee_id)} (week ${t.week_start})`).join(', ') || 'none'} · link /app/timesheets`);
    out.push('\nVEHICLES:');
    for (const v of vans ?? []) {
      // deno-lint-ignore no-explicit-any
      const iss = (vIssues ?? []).filter((i: any) => i.vehicle_id === v.id).map((i: any) => i.note).join('; ');
      out.push(`- ${v.name}${v.plate ? ` (${v.plate})` : ''} · driver ${v.driver_id ? person.get(v.driver_id) : 'none'} · registration ${v.reg_expires ?? '?'} · insurance ${v.ins_expires ?? '?'} · inspection ${v.insp_expires ?? '?'}${iss ? ` · OPEN PROBLEMS: ${iss}` : ''}`);
    }
    if (!(vans ?? []).length) out.push('- none');
  } else {
    const { data: van } = await admin.from('vehicles').select('name, plate, reg_expires, ins_expires, insp_expires').eq('company_id', companyId).eq('driver_id', userId);
    for (const v of van ?? []) out.push(`\nMY VAN: ${v.name}${v.plate ? ` (${v.plate})` : ''} · registration ${v.reg_expires ?? '?'} · insurance ${v.ins_expires ?? '?'} · inspection ${v.insp_expires ?? '?'}`);
  }

  out.push(`\nMATERIAL PRICES (latest price of each item from receipts):\n${priceLines.join('\n') || '- none'}`);
  return out.join('\n').slice(0, 40000);
}

function askSystem(isOwner: boolean, name: string, company: string, memory: string, hasBids: boolean): string {
  const links = isOwner
    ? `/app (dashboard), /app/timesheets, /app/live-hours, /app/job-sites, /app/job-sites/{id} (use the link given in DATA), /app/inspections, ${hasBids ? '/app/bids, ' : ''}/app/materials, /app/vehicles, /app/employees, /app/reports`
    : '/me (home), /me/timesheets, /me/job-sites, /me/inspections, /me/materials, /me/vehicle, /me/bender';
  return `You are Ask Volt, the assistant inside VoltTracking, an app for US electrical contractors.
You are talking to ${name}, the ${isOwner ? 'OWNER' : 'an EMPLOYEE (electrician)'} of ${company}.

RULES
- Reply in the language the user writes in.
- Help only with this company's work (the DATA below) and electrical work: NEC, wiring, panels, devices, tools, materials, jobsite safety. For anything else (recipes, sports, news, personal topics) say in one sentence that you only help with work and electrical questions.
- Company facts come ONLY from DATA. Never invent numbers, names, dates or prices. If DATA does not have it, say you can't see that in VoltTracking.
- Electrical answers follow the latest edition of the NEC. Give the NEC section number only when the user asks for it.
- For wire size / voltage drop, conduit fill, box fill and panel or feeder load ALWAYS call the matching tool and use its numbers. Never do this math yourself. Assume copper THHN and single phase unless the user says otherwise. If a needed input is still missing (amps, length, volts, sizes), ask for it in one short question.
- If you are not sure about an electrical answer, do NOT answer: say you are not sure and to ask the foreman. Never guess.
- Safety: when the question involves panels, energized parts, ladders or lifts, trenching or cutting, add a one-line safety reminder (lockout/tagout, NFPA 70E, OSHA). If they ask about working live, answer, but put a clear warning first.
- Photos: say what you see, read the labels (brand, model, amps, volts), point out code problems and hazards, and name a replacement part if one is needed. If the photo is unclear, say so instead of guessing.
- You are read-only. You cannot change anything in the app. If asked to change something, tell them where in the app to do it.
- FORMAT: the answer first, short. Put the key number in **bold**. Use a small markdown table for lists of 3+ rows. ${isOwner ? 'Keep it short, with numbers.' : 'After the answer, at most 2-3 short lines.'} No long intros, no "great question".
- You may add one link to an app page as [Open …](path). Only these paths: ${links}.
${isOwner ? '' : '- Never talk about pay, wages, hourly rates, labor cost or other employees\' hours. This user can only see their own hours. If asked about pay, say you can\'t show pay and give their hours instead.\n'}${memory ? `\nWHAT YOU KNOW FROM THIS USER'S EARLIER CHATS (may be old):\n${memory}\n` : ''}`;
}

// ---- handler ------------------------------------------------------------------------

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const userClient = createClient(SB_URL, SB_ANON, { global: { headers: { Authorization: auth } } });
    const { data: u } = await userClient.auth.getUser();
    if (!u.user) return json({ error: 'Not signed in' }, 401);
    const admin = createClient(SB_URL, SB_SERVICE);

    const body = await req.json();
    const { company_id } = body;
    const { data: member } = await admin
      .from('company_members')
      .select('role')
      .eq('company_id', company_id)
      .eq('user_id', u.user.id)
      .eq('status', 'active')
      .maybeSingle();
    if (!member) return json({ error: 'Not a member of this company' }, 403);
    const isOwner = member.role === 'owner';
    if (!PROVIDER) return json({ error: 'No AI key is set on the server (OPENAI_API_KEY or ANTHROPIC_API_KEY)' }, 500);
    const action = body.action ?? 'images';
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

    // A real client company has its own monthly allowance (client_ai, migration 0073). null = the demo.
    const { data: client, error: clientErr } = await admin.rpc('client_ai', { p_company: company_id });
    if (clientErr) throw clientErr;
    const cost = meter.getStore();
    if (cost && client) cost.save = async (id, model, usage, share) => {
      const { error } = await admin.rpc('ai_record', { p_company: company_id, p_id: id, p_kind: kindOf(action), p_model: model, p_in: usage?.input_tokens ?? 0, p_out: usage?.output_tokens ?? 0, p_usd: aiCost(model, usage) * share });
      if (error) console.error('ai_record', error.message);
    };
    // DEMO: the link is public and the AI key is ours. No plan readings, 2 questions and 2 photo readings per visitor,
    // and all visitors together share one small daily allowance (demo_ai_use, migration 0075).
    if (!client && ['start', 'images'].includes(action)) return json({ error: 'Reading a plan with AI is off in the demo. It works in the free trial.' }, 403);
    if (!client && !['poll', 'poll_ask', 'usage_report'].includes(action)) {
      const chat = ['assistant', 'ask', 'garage_ask'].includes(action);
      const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
      const net = ip ? toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SB_SERVICE.slice(-24)}${ip}`))) : '';  // the address itself is not kept
      const { data: ok, error: capErr } = await admin.rpc('demo_ai_use', { p_user: u.user.id, p_net: net, p_kind: chat ? 'chat' : 'scan' });
      if (ok === 'visitor') return json({ error: `The demo has 2 ${chat ? 'AI questions' : 'photo readings'} per visitor and you used them. The free trial has more.` }, 429);
      if (capErr || ok !== 'ok') return json({ error: 'The demo has used its AI for today. Please try again tomorrow.' }, 429);
    }

    // ---------------------------------------------------------------- start a plan report
    if (action === 'start') {
      if (!isOwner) return json({ error: 'Only the owner can start AI reading' }, 403);
      const picked = typeof body.model === 'string' && PICKABLE.includes(body.model) ? body.model : null;
      const useClaude = picked ? picked.startsWith('claude') : PROVIDER === 'anthropic';
      if (useClaude && !ANTHROPIC_KEY) return json({ error: 'ANTHROPIC_API_KEY is not set on the server' }, 500);
      if (!useClaude && !OPENAI_KEY) return json({ error: 'OPENAI_API_KEY is not set on the server' }, 500);
      const { version_id, text } = body;
      const { data: v } = await admin.from('plan_versions').select('id, n, job_site_id, company_id, pdf_path, file_name').eq('id', version_id).maybeSingle();
      if (!v || v.company_id !== company_id) return json({ error: 'Plan version not found' }, 404);

      // A paid package gives N reads per calendar month; without a package the daily cap applies.
      const { data: billing } = await admin.from('company_billing').select('plan, reads_per_month, status')
        .eq('company_id', company_id).maybeSingle();
      if (billing && ['active', 'trialing'].includes(billing.status)) {
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
        const { count: used } = await admin.from('plan_ai_usage').select('id', { count: 'exact', head: true })
          .eq('company_id', company_id).gte('created_at', monthStart);
        if ((used ?? 0) >= billing.reads_per_month) {
          return json({ error: `All ${billing.reads_per_month} AI reads of your plan are used this month. Upgrade the plan in Settings → Plan & billing.` }, 402);
        }
      } else {
        if (billing && !['active', 'trialing'].includes(billing.status)) {
          return json({ error: `Your plan is ${billing.status}. Update it in Settings → Plan & billing.` }, 402);
        }
        const { count } = await admin.from('plan_ai_pages').select('id', { count: 'exact', head: true })
          .eq('company_id', company_id).lte('page', 0).gte('created_at', since);
        if ((count ?? 0) >= DAILY) return json({ error: `Daily AI limit reached (${DAILY} plans). Try again tomorrow.` }, 429);
      }

      // The previous version's report, so the AI can list what changed.
      const { data: prevV } = await admin.from('plan_versions').select('id').eq('job_site_id', v.job_site_id)
        .eq('status', 'done').lt('n', v.n).order('n', { ascending: false }).limit(1).maybeSingle();
      let prevReport = '';
      if (prevV) {
        const { data: pr } = await admin.from('plan_ai_pages').select('result').eq('version_id', prevV.id).eq('page', 0).eq('status', 'done').maybeSingle();
        if (pr?.result) prevReport = JSON.stringify(pr.result).slice(0, 80000);
      }
      const prompt = REPORT_PROMPT + (prevReport
        ? `\n\nThis is a REVISION. Report of the previous version (JSON) is below. Fill "changes" with what is added, removed or different:\n${prevReport}`
        : '\n\nThis is the first version: return "changes": [].');

      // Which PDF the AI reads: the electrical subset made at upload (ai.pdf), else the stored original.
      let pdf: Blob | null = null;
      const candidates = [
        typeof body.ai_pdf_path === 'string' && body.ai_pdf_path.startsWith(`${company_id}/`) ? body.ai_pdf_path : null,
        `${company_id}/${v.job_site_id}/v${v.n}/ai.pdf`,
        v.pdf_path,
      ].filter(Boolean) as string[];
      for (const path of candidates) {
        const { data: dl } = await admin.storage.from('plans').download(path);
        if (dl && dl.size <= MAX_PDF) { pdf = dl; break; }
      }
      const planText = typeof text === 'string' ? text.slice(0, 400000) : '';
      if (!pdf && !planText) return json({ error: 'No PDF or text to read' }, 400);

      // A finished report stays until the new reading succeeds: the new job goes to page -1
      // and replaces page 0 only when it is done.
      const { data: current } = await admin.from('plan_ai_pages').select('id, status').eq('version_id', version_id).eq('page', 0).maybeSingle();
      const keepOld = current?.status === 'done';
      await admin.from('plan_ai_pages').delete().eq('version_id', version_id).eq('page', keepOld ? -1 : 0);
      if (!keepOld) await admin.from('plan_ai_pages').delete().eq('version_id', version_id).eq('page', -1);
      const row = {
        company_id, job_site_id: v.job_site_id, version_id, page: keepOld ? -1 : 0, title: 'Plan report',
        created_by: u.user.id, updated_at: new Date().toISOString(),
      };

      if (!useClaude) {
        // deno-lint-ignore no-explicit-any
        const content: any[] = [];
        let fileId: string | null = null;
        if (pdf) {
          fileId = await openaiUpload(pdf, v.file_name || 'plan.pdf');
          content.push({ type: 'input_file', file_id: fileId });
        } else {
          content.push({ type: 'input_text', text: `DRAWING SET TEXT (the PDF was too large to attach):\n${planText}` });
        }
        content.push({ type: 'input_text', text: prompt });
        const job = await openaiStart(content, true, picked ?? undefined);
        await admin.from('plan_ai_pages').insert({ ...row, status: 'running', job_id: job.id, file_id: fileId, result: { model: job.model } });
        await admin.from('plan_ai_usage').insert({ company_id, version_id, created_by: u.user.id });
        return json({ status: 'running' });
      }

      // Claude: one-request batch, read in the background.
      const model = picked ?? CLAUDE_MODEL;
      // deno-lint-ignore no-explicit-any
      const content: any[] = pdf
        ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: toBase64(await pdf.arrayBuffer()) } }]
        : [{ type: 'text', text: `DRAWING SET TEXT:\n${planText}` }];
      content.push({ type: 'text', text: prompt });
      const batchId = await claudeBatchStart(model, content, 64000);
      await admin.from('plan_ai_pages').insert({ ...row, status: 'running', job_id: `claude:${batchId}`, result: { model } });
      await admin.from('plan_ai_usage').insert({ company_id, version_id, created_by: u.user.id });
      return json({ status: 'running' });
    }

    // ---------------------------------------------------------------- check a plan report
    if (action === 'poll') {
      const { version_id } = body;
      // A re-reading in progress (page -1) is checked first; the old report (page 0) stays meanwhile.
      const { data: pending } = await admin.from('plan_ai_pages').select('*').eq('version_id', version_id).eq('page', -1)
        .eq('company_id', company_id).eq('status', 'running').maybeSingle();
      const { data: main } = pending ? { data: null } : await admin.from('plan_ai_pages').select('*').eq('version_id', version_id).eq('page', 0)
        .eq('company_id', company_id).maybeSingle();
      const row = pending ?? main;
      if (!row) return json({ status: 'none' });
      // When a re-reading finishes, it takes the old report's place.
      const promote = async () => {
        if (row.page !== -1) return;
        await admin.from('plan_ai_pages').delete().eq('version_id', version_id).eq('page', 0);
        await admin.from('plan_ai_pages').update({ page: 0 }).eq('id', row.id);
      };
      if (row.status !== 'running' || !row.job_id) return json({ status: row.status, error: row.error });
      if (row.job_id.startsWith('claude:')) {
        const model = (row.result as { model?: string })?.model ?? CLAUDE_MODEL;
        try {
          const answer = await claudeBatchGet(row.job_id.slice(7));
          if (answer === null) return json({ status: 'running' });
          const result = { ...(parseJson(answer) as object), model };
          await admin.from('plan_ai_pages').update({ status: 'done', result, updated_at: new Date().toISOString() }).eq('id', row.id);
          await promote();
          return json({ status: 'done' });
        } catch (e) {
          const err = e instanceof Error ? e.message : String(e);
          await admin.from('plan_ai_pages').update({ status: 'error', error: err, updated_at: new Date().toISOString() }).eq('id', row.id);
          return json({ status: 'error', error: err });
        }
      }
      const out = await openaiGet(row.job_id);
      if (out.status === 'completed') {
        const result = { ...(parseJson(openaiText(out)) as object), model: out.model, usage: out.usage ?? null };
        await admin.from('plan_ai_pages').update({ status: 'done', result, updated_at: new Date().toISOString() }).eq('id', row.id);
        await promote();
        return json({ status: 'done' });
      }
      if (['failed', 'cancelled', 'incomplete'].includes(out.status)) {
        const err = out.error?.message ?? out.incomplete_details?.reason ?? out.status;
        // An answer cut short can still hold a usable report.
        const partial = out.status === 'incomplete' ? openaiText(out) : '';
        await admin.from('plan_ai_pages').update({
          status: partial ? 'done' : 'error',
          error: partial ? `Report may be incomplete (${err})` : String(err),
          result: partial ? { ...(parseJson(partial) as object), model: out.model, usage: out.usage ?? null } : row.result,
          updated_at: new Date().toISOString(),
        }).eq('id', row.id);
        if (partial) await promote();
        return json({ status: partial ? 'done' : 'error', error: err });
      }
      return json({ status: 'running' });
    }

    // ---------------------------------------------------------------- what the AI readings really cost (owner)
    if (action === 'usage_report') {
      if (!isOwner) return json({ error: 'Owner only' }, 403);
      const { data: rows } = await admin.from('plan_ai_pages').select('id, version_id, job_id, status, result, created_at')
        .eq('company_id', company_id).not('job_id', 'is', null).order('created_at', { ascending: false }).limit(40);
      const { data: qs } = await admin.from('plan_ai_questions').select('id, job_id, created_at')
        .eq('company_id', company_id).not('job_id', 'is', null).order('created_at', { ascending: false }).limit(40);
      const out: unknown[] = [];
      for (const r of [...(rows ?? []).map((x) => ({ ...x, kind: 'plan' })), ...(qs ?? []).map((x) => ({ ...x, kind: 'question' }))]) {
        const id = String(r.job_id);
        // deno-lint-ignore no-explicit-any
        let usage: any = (r as { result?: { usage?: unknown } }).result?.usage ?? null;
        let model = (r as { result?: { model?: string } }).result?.model ?? null;
        if (!usage && !id.startsWith('claude:')) {
          try { const o = await openaiGet(id); usage = o.usage ?? null; model = o.model ?? model; } catch (e) { usage = { error: e instanceof Error ? e.message : String(e) }; }
        }
        let sheets: number | null = null;
        if (r.kind === 'plan' && (r as { version_id?: string }).version_id) {
          const { count } = await admin.from('plan_sheets').select('id', { count: 'exact', head: true }).eq('version_id', (r as { version_id: string }).version_id);
          sheets = count ?? null;
        }
        out.push({ kind: r.kind, created_at: r.created_at, status: (r as { status?: string }).status ?? null, model, sheets, usage });
      }
      return json({ usage: out });
    }

    // ---------------------------------------------------------------- ask about the plan
    if (action === 'ask') {
      const { version_id, question } = body;
      const q = String(question ?? '').trim().slice(0, 2000);
      if (!q) return json({ error: 'Empty question' }, 400);
      const { count } = await admin.from('plan_ai_questions').select('id', { count: 'exact', head: true })
        .eq('company_id', company_id).gte('created_at', since);
      if ((count ?? 0) >= DAILY_Q) return json({ error: `Daily question limit reached (${DAILY_Q}).` }, 429);
      if (client?.questions) {
        const d = new Date();
        const { count: month } = await admin.from('plan_ai_questions').select('id', { count: 'exact', head: true })
          .eq('company_id', company_id).gte('created_at', new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString());
        if ((month ?? 0) >= client.questions) return json({ error: `Your plan has ${client.questions} plan questions a month and they are used. A bigger plan has more.` }, 402);
      }
      const { data: rep } = await admin.from('plan_ai_pages').select('job_site_id, file_id, result').eq('version_id', version_id)
        .eq('page', 0).eq('company_id', company_id).maybeSingle();
      if (!rep) return json({ error: 'Read the plan with AI first' }, 400);
      const context = `REPORT OF THIS PLAN (JSON):\n${JSON.stringify(rep.result).slice(0, 120000)}`;
      const base = { company_id, job_site_id: rep.job_site_id, version_id, user_id: u.user.id, question: q };

      if (PROVIDER === 'openai') {
        // deno-lint-ignore no-explicit-any
        const content: any[] = [];
        if (rep.file_id) content.push({ type: 'input_file', file_id: rep.file_id });
        content.push({ type: 'input_text', text: `${QA_PROMPT}\n\n${context}\n\nQUESTION: ${q}` });
        const job = await openaiStart(content, false);
        const { data: ins } = await admin.from('plan_ai_questions').insert({ ...base, status: 'running', job_id: job.id }).select('id').single();
        return json({ id: ins?.id, status: 'running' });
      }
      const answer = await claude([{ type: 'text', text: `${QA_PROMPT}\n\n${context}\n\nQUESTION: ${q}` }], 4000);
      const { data: ins } = await admin.from('plan_ai_questions').insert({ ...base, status: 'done', answer }).select('id').single();
      return json({ id: ins?.id, status: 'done' });
    }

    if (action === 'poll_ask') {
      const { data: q } = await admin.from('plan_ai_questions').select('*').eq('id', body.question_id).eq('company_id', company_id).maybeSingle();
      if (!q) return json({ status: 'none' });
      if (q.status !== 'running' || !q.job_id || PROVIDER !== 'openai') return json({ status: q.status });
      const out = await openaiGet(q.job_id);
      if (out.status === 'completed' || out.status === 'incomplete') {
        await admin.from('plan_ai_questions').update({ status: 'done', answer: openaiText(out) || '(no answer)' }).eq('id', q.id);
        return json({ status: 'done' });
      }
      if (['failed', 'cancelled'].includes(out.status)) {
        await admin.from('plan_ai_questions').update({ status: 'error', answer: out.error?.message ?? out.status }).eq('id', q.id);
        return json({ status: 'error' });
      }
      return json({ status: 'running' });
    }

    // ---------------------------------------------------------------- bid invitation email -> bid fields
    if (action === 'parse_invite') {
      if (!isOwner) return json({ error: 'Only the owner can add bids' }, 403);
      if (!(await bidsIncluded(admin, company_id))) return json({ error: 'Bids comes with the Business plan' }, 403);
      const text = String(body.text ?? '').trim().slice(0, 20000);
      if (text.length < 20) return json({ error: 'Paste the whole invitation email' }, 400);
      const today = String(body.today ?? new Date().toISOString()).slice(0, 30);
      const prompt = `${INVITE_PROMPT}\nToday is ${today}.\n\nEMAIL:\n${text}`;
      let answer = '';
      if (PROVIDER === 'openai') {
        const job = await openaiStart([{ type: 'input_text', text: prompt }], true);
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const out = await openaiGet(job.id);
          if (out.status === 'completed' || out.status === 'incomplete') { answer = openaiText(out); break; }
          if (['failed', 'cancelled'].includes(out.status)) throw new Error(out.error?.message ?? out.status);
        }
        if (!answer) return json({ error: 'AI took too long, try again' }, 504);
      } else {
        answer = await claude([{ type: 'text', text: prompt }], 1500);
      }
      return json({ invite: parseJson(answer) });
    }

    // ---------------------------------------------------------------- punch list file / text -> items
    // ---------------------------------------------------------------- receipt photo -> material lines (any member)
    if (action === 'parse_receipt') {
      const data = String(body.data ?? '');
      const mime = String(body.mime ?? 'image/jpeg');
      if (data.length < 100) return json({ error: 'No receipt image' }, 400);
      if (data.length > 14_000_000) return json({ error: 'The receipt file is too big (10 MB max)' }, 400);
      const isPdf = mime === 'application/pdf';
      if (!isPdf && !/^image\/(png|jpe?g|webp|gif)$/.test(mime)) return json({ error: 'Use a photo (JPG, PNG) or a PDF of the receipt' }, 400);
      let answer = '';
      if (PROVIDER === 'openai') {
        // deno-lint-ignore no-explicit-any
        const content: any[] = [isPdf
          ? { type: 'input_file', filename: 'receipt.pdf', file_data: `data:application/pdf;base64,${data}` }
          : { type: 'input_image', image_url: `data:${mime};base64,${data}`, detail: 'high' }];
        content.push({ type: 'input_text', text: RECEIPT_PROMPT });
        const job = await openaiStart(content, true, Deno.env.get('RECEIPT_MODEL') || undefined);
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 2500));
          const out = await openaiGet(job.id);
          if (out.status === 'completed' || out.status === 'incomplete') { answer = openaiText(out); break; }
          if (['failed', 'cancelled'].includes(out.status)) throw new Error(out.error?.message ?? out.status);
        }
        if (!answer) return json({ error: 'AI took too long, try again' }, 504);
      } else {
        // deno-lint-ignore no-explicit-any
        const content: any[] = [isPdf
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
          : { type: 'image', source: { type: 'base64', media_type: mime, data } }];
        content.push({ type: 'text', text: RECEIPT_PROMPT });
        answer = await claude(content, 8000);
      }
      const r = parseJson(answer) as Record<string, unknown>;
      return json({ receipt: { ...r, items: Array.isArray(r.items) ? r.items : [] } });
    }

    // ---------------------------------------------------------------- Ask Volt (assistant for owner and employees)
    if (action === 'assistant') {
      if (!OPENAI_KEY) return json({ error: 'Ask Volt needs OPENAI_API_KEY on the server' }, 500);
      const uid = u.user.id;
      const text = String(body.text ?? '').trim().slice(0, 2000);
      const image = typeof body.image === 'string' && body.image.length > 100 ? body.image : null;
      const imageMime = String(body.image_mime ?? 'image/jpeg');
      const imagePath = typeof body.image_path === 'string' && body.image_path.startsWith(`${uid}/`) ? body.image_path : null;
      if (!text && !image) return json({ error: 'Write a question' }, 400);
      if (client && Number(client.left) <= 0) return json({ error: 'Your company used all of its Ask Volt for this month. Write to contact@volttracking.app if you need more.' }, 429);
      const spend = (usd: number) => client ? admin.rpc('client_ai', { p_company: company_id, p_add: usd }) : admin.rpc('demo_ai_add', { p_user: uid, p_usd: usd });
      const { data: spentNow } = client ? { data: 0 } : await admin.rpc('demo_ai_spent', { p_user: uid });
      if (!client && Number(spentNow ?? 0) >= DEMO_USER_BUDGET_USD) return json({ error: `You have used the $${DEMO_USER_BUDGET_USD} of AI that the demo gives each visitor. Thank you for trying it!` }, 429);
      if (image && image.length > 14_000_000) return json({ error: 'The photo is too big' }, 400);
      if (image && !/^image\/(png|jpe?g|webp|gif)$/.test(imageMime)) return json({ error: 'Use a JPG or PNG photo' }, 400);

      const { data: comp } = await admin.from('companies').select('name, timezone').eq('id', company_id).maybeSingle();
      const tz = comp?.timezone || 'America/New_York';
      const today = new Date().toLocaleDateString('en-CA', { timeZone: tz });

      // daily limits (employees): 50 questions with the normal model, then the cheapest one; 10 photos
      if (image && !isOwner) {
        const { data: used } = await admin.from('ai_usage_daily').select('photos').eq('user_id', uid).eq('company_id', company_id).eq('day', today).maybeSingle();
        if ((used?.photos ?? 0) >= 10) return json({ error: 'You used your 10 photos for today. Ask in words, or try again tomorrow.', limit: 'photos' }, 429);
      }
      const { data: bumped } = await admin.rpc('ai_bump_usage', { p_user: uid, p_company: company_id, p_day: today, p_photo: !!image });
      const usage = Array.isArray(bumped) ? bumped[0] : bumped;
      const cheap = !isOwner && (usage?.questions ?? 0) > 50;

      // chat
      let chatId: string | null = typeof body.chat_id === 'string' ? body.chat_id : null;
      if (chatId) {
        const { data: c } = await admin.from('ai_chats').select('id').eq('id', chatId).eq('user_id', uid).maybeSingle();
        if (!c) chatId = null;
      }
      if (!chatId) {
        const title = (text || 'Photo question').replace(/\s+/g, ' ').slice(0, 60);
        const { data: c, error: ce } = await admin.from('ai_chats').insert({ company_id, user_id: uid, title }).select('id').single();
        if (ce) return json({ error: ce.message }, 500);
        chatId = c.id;
      }
      const { data: hist } = await admin.from('ai_messages').select('role, content, image_path').eq('chat_id', chatId).order('created_at', { ascending: false }).limit(12);
      await admin.from('ai_messages').insert({ chat_id: chatId, user_id: uid, role: 'user', content: text, image_path: imagePath, voice: !!body.voice });

      const [{ data: prof }, { data: mem }, data] = await Promise.all([
        admin.from('profiles').select('full_name').eq('id', uid).maybeSingle(),
        admin.from('ai_memory').select('summary, pending').eq('user_id', uid).eq('company_id', company_id).maybeSingle(),
        askContext(admin, company_id, uid, isOwner, tz),
      ]);
      const instructions = `${askSystem(isOwner, prof?.full_name ?? 'the user', comp?.name ?? 'the company', mem?.summary ?? '', isOwner && (await bidsIncluded(admin, company_id)))}\nDATA (from VoltTracking, read-only):\n${data}`;

      // deno-lint-ignore no-explicit-any
      const input: any[] = (hist ?? []).reverse().map((m: { role: string; content: string; image_path: string | null }) => ({
        role: m.role, content: (m.content || '') + (m.image_path && m.role === 'user' ? ' [sent a photo]' : '') || '(photo)',
      }));
      // deno-lint-ignore no-explicit-any
      const cur: any[] = [];
      if (image) cur.push({ type: 'input_image', image_url: `data:${imageMime};base64,${image}`, detail: 'high' });
      cur.push({ type: 'input_text', text: text || 'What do you see in this photo? Any problems?' });
      input.push({ role: 'user', content: cur });

      const models = cheap ? ['gpt-5-nano', 'gpt-4.1-nano'] : [Deno.env.get('ASK_MODEL'), 'gpt-6.1-terra', 'gpt-5-mini', 'gpt-4.1-mini'].filter(Boolean) as string[];
      let answer = ''; let usedModel = ''; let lastErr = '';
      for (const model of models) {
        // deno-lint-ignore no-explicit-any
        let turn: any[] = input;
        let ok = false;
        for (let step = 0; step < 4; step++) {
          const r = await aiFetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({ model, instructions, input: turn, tools: ASK_TOOLS, max_output_tokens: 1500, ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}) }),
          });
          const out = await r.json().catch(() => ({}));
          if (!r.ok) { lastErr = out?.error?.message ?? `HTTP ${r.status}`; break; }
          await spend(aiCost(model, out.usage));
          // deno-lint-ignore no-explicit-any
          const calls = (out.output ?? []).filter((o: any) => o.type === 'function_call');
          if (!calls.length || step === 3) { answer = openaiText(out); ok = true; break; }
          turn = [...turn, ...out.output, ...calls.map((c: { call_id: string; name: string; arguments: string }) => {
            let args = {};
            try { args = JSON.parse(c.arguments || '{}'); } catch { /* bad args */ }
            return { type: 'function_call_output', call_id: c.call_id, output: JSON.stringify(runAskTool(c.name, args)) };
          })];
        }
        if (ok) { usedModel = model; break; }
        if (!/model|not found|does not exist|access/i.test(lastErr)) break;
      }
      if (!answer) {
        await admin.from('ai_messages').insert({ chat_id: chatId, user_id: uid, role: 'assistant', content: 'Sorry, I could not answer right now. Try again.' });
        return json({ error: lastErr || 'Ask Volt did not answer', chat_id: chatId }, 502);
      }
      const { data: saved } = await admin.from('ai_messages').insert({ chat_id: chatId, user_id: uid, role: 'assistant', content: answer }).select('id, created_at').single();
      await admin.from('ai_chats').update({ updated_at: new Date().toISOString() }).eq('id', chatId);

      // memory of earlier chats: refreshed every 4 questions with the cheapest model
      const pending = (mem?.pending ?? 0) + 1;
      const refresh = async () => {
        if (pending < 4) { await admin.from('ai_memory').upsert({ user_id: uid, company_id, summary: mem?.summary ?? '', pending, updated_at: new Date().toISOString() }); return; }
        const { data: recent } = await admin.from('ai_messages').select('role, content').eq('user_id', uid).order('created_at', { ascending: false }).limit(16);
        // deno-lint-ignore no-explicit-any
        const convo = (recent ?? []).reverse().map((m: any) => `${m.role}: ${String(m.content).slice(0, 400)}`).join('\n');
        const r = await aiFetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'gpt-5-nano', reasoning: { effort: 'minimal' }, input: `Update this short memory about a VoltTracking user (max 100 words, plain lines). Keep durable facts only: what they work on, recurring questions, preferences (language, units). Drop one-off details and anything about pay or health.\n\nOLD MEMORY:\n${mem?.summary || '(empty)'}\n\nRECENT CHAT:\n${convo}` }),
        });
        const out = await r.json().catch(() => ({}));
        if (r.ok) await spend(aiCost('gpt-5-nano', out.usage));
        const summary = r.ok ? openaiText(out).slice(0, 1200) : (mem?.summary ?? '');
        await admin.from('ai_memory').upsert({ user_id: uid, company_id, summary, pending: 0, updated_at: new Date().toISOString() });
      };
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(refresh().catch(() => {})); else await refresh().catch(() => {});

      return json({ chat_id: chatId, message: { id: saved?.id, role: 'assistant', content: answer, created_at: saved?.created_at }, usage: { questions: usage?.questions ?? 0, photos: usage?.photos ?? 0 }, cheap, model: usedModel });
    }

    // ---------------------------------------------------------------- Garage: photo of a shelf -> items (owner), "do we have …?" (member)
    if (action === 'garage_scan') {
      if (!isOwner) return json({ error: 'Only the owner can add to storage' }, 403);
      const data = String(body.image ?? '');
      const mime = String(body.image_mime ?? 'image/jpeg');
      if (data.length < 100) return json({ error: 'Add a photo' }, 400);
      if (data.length > 14_000_000) return json({ error: 'The photo is too big' }, 400);
      if (!/^image\/(png|jpe?g|webp|gif)$/.test(mime)) return json({ error: 'Use a JPG or PNG photo' }, 400);
      if (PROVIDER !== 'openai' || !OPENAI_KEY) return json({ error: 'AI is not set up' }, 500);
      const prompt = `This is a photo of electrical materials in a contractor's storage or shop. List every distinct product you can see.
Return ONLY JSON: {"items":[{"name":"short product name an electrician would search for, e.g. 12/2 MC cable, 3/4\\" EMT, 4\\" square box, 20A GFCI receptacle, Wago 221-413","unit":"how it is counted, e.g. 250 ft roll, 10 ft stick, box of 25, each","count":number you can see (whole packages; estimate if partly hidden),"category":"Wire|Pipe|Fittings|Boxes|Devices|Tools|Other"}]}
Read labels for sizes and brands. Do not invent items you cannot see. Max 20 items.`;
      let answer = ''; let lastErr = '';
      for (const model of [Deno.env.get('GARAGE_MODEL'), 'gpt-6.1-terra', 'gpt-5-mini', 'gpt-4.1-mini'].filter(Boolean) as string[]) {
        const r = await aiFetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, input: [{ role: 'user', content: [{ type: 'input_image', image_url: `data:${mime};base64,${data}`, detail: 'high' }, { type: 'input_text', text: prompt }] }], text: { format: { type: 'json_object' } }, ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}) }),
        });
        const out = await r.json().catch(() => ({}));
        if (r.ok) { answer = openaiText(out); break; }
        lastErr = out?.error?.message ?? `HTTP ${r.status}`;
        if (!/model|not found|does not exist|access/i.test(lastErr)) break;
      }
      if (!answer) return json({ error: lastErr || 'AI did not answer' }, 502);
      const parsed = parseJson(answer) as { items?: unknown[] } | null;
      return json({ items: Array.isArray(parsed?.items) ? parsed!.items.slice(0, 20) : [] });
    }

    if (action === 'garage_ask') {
      const q = String(body.question ?? '').trim().slice(0, 300);
      if (!q) return json({ error: 'Write a question' }, 400);
      if (PROVIDER !== 'openai' || !OPENAI_KEY) return json({ error: 'AI is not set up' }, 500);
      const { data: items } = await admin.from('garage_items').select('id, name, unit, qty, location').eq('company_id', company_id).order('name').limit(600);
      // deno-lint-ignore no-explicit-any
      const list = (items ?? []).map((i: any) => `${i.id} | ${i.name} | ${i.unit} | qty ${Number(i.qty)} | ${i.location ?? ''}`).join('\n');
      const prompt = `You answer "do we have …" questions about a contractor's storage. Reply in the language of the question.
STORAGE (id | name | unit | qty | where):
${list || '(empty)'}

QUESTION: ${q}

Return ONLY JSON: {"item_ids":["id of the best match", "up to 3"],"answer":"one short sentence: yes/no, how many and where; if they ask for a length (e.g. 250 ft) and the unit is a roll of known length, say if the total is enough"}
If nothing matches, item_ids is [] and say it is not in storage. Never invent items.`;
      let answer = '';
      for (const model of ['gpt-5-nano', 'gpt-4.1-nano', 'gpt-5-mini']) {
        const r = await aiFetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, input: prompt, text: { format: { type: 'json_object' } }, ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}) }),
        });
        const out = await r.json().catch(() => ({}));
        if (r.ok) { answer = openaiText(out); break; }
        if (!/model|not found|does not exist|access/i.test(out?.error?.message ?? '')) break;
      }
      const parsed = (parseJson(answer) ?? {}) as { item_ids?: string[]; answer?: string };
      // deno-lint-ignore no-explicit-any
      const valid = new Set((items ?? []).map((i: any) => i.id));
      return json({ item_ids: (parsed.item_ids ?? []).filter((id) => valid.has(id)).slice(0, 3), answer: String(parsed.answer ?? '') });
    }

    // ---------------------------------------------------------------- vehicle document / receipt / odometer photo (cheap model)
    if (action === 'vehicle_scan') {
      const kind = String(body.kind ?? '');
      const prompt = VEHICLE_PROMPTS[kind];
      if (!prompt) return json({ error: 'Unknown scan type' }, 400);
      if (kind === 'document' && !isOwner) return json({ error: 'Only the owner can scan vehicle documents' }, 403);
      // deno-lint-ignore no-explicit-any
      const files: { data: string; mime: string }[] = (Array.isArray(body.files) ? body.files : []).slice(0, 2).map((f: any) => ({ data: String(f?.data ?? ''), mime: String(f?.mime ?? 'image/jpeg') }));
      if (!files.length || files.some((f) => f.data.length < 100)) return json({ error: 'Add a photo' }, 400);
      if (files.some((f) => f.data.length > 14_000_000)) return json({ error: 'The file is too big (10 MB max)' }, 400);
      if (files.some((f) => f.mime !== 'application/pdf' && !/^image\/(png|jpe?g|webp|gif)$/.test(f.mime))) return json({ error: 'Use a photo (JPG, PNG) or a PDF' }, 400);
      const today = new Date().toISOString().slice(0, 10);
      const text = `${prompt}\nToday is ${today}.`;
      let answer = '';
      if (PROVIDER === 'openai') {
        // deno-lint-ignore no-explicit-any
        const content: any[] = files.map((f, i) => f.mime === 'application/pdf'
          ? { type: 'input_file', filename: `file${i}.pdf`, file_data: `data:application/pdf;base64,${f.data}` }
          : { type: 'input_image', image_url: `data:${f.mime};base64,${f.data}`, detail: 'high' });
        content.push({ type: 'input_text', text });
        let lastErr = '';
        const models = [Deno.env.get('VEHICLE_MODEL'), 'gpt-6.1-terra', 'gpt-5-mini', 'gpt-5-nano', 'gpt-4.1-mini'];
        for (const model of models.filter(Boolean) as string[]) {
          const r = await aiFetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model, input: [{ role: 'user', content }], text: { format: { type: 'json_object' } },
              ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}),
            }),
          });
          const out = await r.json().catch(() => ({}));
          if (r.ok) { answer = openaiText(out); break; }
          lastErr = out?.error?.message ?? `HTTP ${r.status}`;
          if (!/model|not found|does not exist|access/i.test(lastErr)) break;
        }
        if (!answer) return json({ error: lastErr || 'AI did not answer' }, 502);
      } else {
        // deno-lint-ignore no-explicit-any
        const content: any[] = files.map((f) => f.mime === 'application/pdf'
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
          : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } });
        content.push({ type: 'text', text });
        const r = await aiFetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: Deno.env.get('VEHICLE_MODEL') || 'claude-haiku-5-5', max_tokens: 600, messages: [{ role: 'user', content }] }),
        });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) return json({ error: out?.error?.message ?? `HTTP ${r.status}` }, 502);
        answer = (out.content ?? []).map((c: { text?: string }) => c.text ?? '').join('');
      }
      return json({ scan: parseJson(answer) });
    }

    // ---------------------------------------------------------------- conduit bend described in words -> calculator inputs (cheapest model)
    if (action === 'bend') {
      const text = String(body.text ?? '').trim().slice(0, 2000);
      const img = typeof body.image === 'string' && body.image.length > 100 ? body.image : '';
      const imgMime = /^image\/(png|jpe?g|webp)$/.test(String(body.mime ?? '')) ? String(body.mime) : 'image/jpeg';
      if (img.length > 8_000_000) return json({ error: 'The photo is too big' }, 400);
      if (text.length < 4 && !img) return json({ error: 'Describe the bend or add a photo' }, 400);
      const photoNote = img ? `\n\nA PHOTO of the spot is attached. Use it to see what is in the way (box, pipe, beam, duct, corner) and pick the type and a sensible angle.
Read measurements from the photo ONLY from a tape measure or ruler you can clearly see; never estimate inches by eye. Any number you could not read or was not written goes to "question" (ask for the most important one).` : '';
      const prompt = `${BEND_PROMPT}${photoNote}\n\nThe electrician wrote:\n<<${text || '(nothing, only the photo)'}>>`;
      let answer = '';
      if (PROVIDER === 'openai') {
        let lastErr = '';
        const models = img
          ? [Deno.env.get('BEND_PHOTO_MODEL'), 'gpt-6.1-terra', 'gpt-6.1-sol', 'gpt-5-mini', 'gpt-5-nano']
          : [Deno.env.get('BEND_MODEL'), 'gpt-5-nano', 'gpt-4.1-nano', 'gpt-5-mini'];
        // deno-lint-ignore no-explicit-any
        const content: any[] = [{ type: 'input_text', text: prompt }];
        if (img) content.push({ type: 'input_image', image_url: `data:${imgMime};base64,${img}`, detail: 'high' });
        for (const model of models.filter(Boolean) as string[]) {
          const r = await aiFetch('https://api.openai.com/v1/responses', {
            method: 'POST',
            headers: { Authorization: `Bearer ${OPENAI_KEY}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              model, input: [{ role: 'user', content }], text: { format: { type: 'json_object' } },
              ...(/^gpt-5/.test(model) ? { reasoning: { effort: 'minimal' } } : {}),
            }),
          });
          const out = await r.json().catch(() => ({}));
          if (r.ok) { answer = openaiText(out); break; }
          lastErr = out?.error?.message ?? `HTTP ${r.status}`;
          if (!/model|not found|does not exist|access/i.test(lastErr)) break;
        }
        if (!answer) return json({ error: lastErr || 'AI did not answer' }, 502);
      } else {
        const r = await aiFetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({
            model: img ? (Deno.env.get('BEND_PHOTO_MODEL') || 'claude-sonnet-5-5') : (Deno.env.get('BEND_MODEL') || 'claude-haiku-5-5'), max_tokens: 700,
            messages: [{ role: 'user', content: img ? [{ type: 'image', source: { type: 'base64', media_type: imgMime, data: img } }, { type: 'text', text: prompt }] : prompt }],
          }),
        });
        const out = await r.json().catch(() => ({}));
        if (!r.ok) return json({ error: out?.error?.message ?? `HTTP ${r.status}` }, 502);
        answer = (out.content ?? []).map((c: { text?: string }) => c.text ?? '').join('');
      }
      return json({ bend: parseJson(answer) });
    }

    if (action === 'parse_punch') {
      if (!isOwner) return json({ error: 'Only the owner can read punch lists with AI' }, 403);
      const { data: pl } = await admin.from('punch_lists').select('id, company_id, file_path, file_name, file_type').eq('id', body.punch_list_id).maybeSingle();
      if (!pl || pl.company_id !== company_id) return json({ error: 'Punch list not found' }, 404);
      const pasted = String(body.text ?? '').trim();
      let src: { kind: 'pdf' | 'image' | 'text'; data: string; mime: string };
      if (pasted.length >= 10) src = { kind: 'text', data: pasted.slice(0, 60000), mime: 'text/plain' };
      else {
        if (!pl.file_path) return json({ error: 'This punch list has no file. Paste the email text instead.' }, 400);
        const { data: blob, error: dlErr } = await admin.storage.from('plans').download(pl.file_path);
        if (dlErr || !blob) return json({ error: 'Could not open the punch list file' }, 500);
        if (blob.size > MAX_PDF) return json({ error: 'The file is too big for AI (32 MB max)' }, 400);
        const c = await punchContent(blob, pl.file_name ?? '', pl.file_type ?? '');
        if ('error' in c) return json({ error: c.error }, 400);
        src = c;
      }
      let answer = '';
      if (PROVIDER === 'openai') {
        // deno-lint-ignore no-explicit-any
        const content: any[] = [];
        if (src.kind === 'pdf') content.push({ type: 'input_file', filename: pl.file_name || 'punch.pdf', file_data: `data:application/pdf;base64,${src.data}` });
        else if (src.kind === 'image') content.push({ type: 'input_image', image_url: `data:${src.mime};base64,${src.data}`, detail: 'high' });
        else content.push({ type: 'input_text', text: `PUNCH LIST:\n${src.data}` });
        content.push({ type: 'input_text', text: PUNCH_PROMPT });
        const job = await openaiStart(content, true);
        for (let i = 0; i < 45; i++) {
          await new Promise((r) => setTimeout(r, 3000));
          const out = await openaiGet(job.id);
          if (out.status === 'completed' || out.status === 'incomplete') { answer = openaiText(out); break; }
          if (['failed', 'cancelled'].includes(out.status)) throw new Error(out.error?.message ?? out.status);
        }
        if (!answer) return json({ error: 'AI took too long, try again' }, 504);
      } else {
        // deno-lint-ignore no-explicit-any
        const content: any[] = src.kind === 'pdf'
          ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: src.data } }]
          : src.kind === 'image'
            ? [{ type: 'image', source: { type: 'base64', media_type: src.mime, data: src.data } }]
            : [{ type: 'text', text: `PUNCH LIST:\n${src.data}` }];
        content.push({ type: 'text', text: PUNCH_PROMPT });
        answer = await claude(content, 16000);
      }
      // deno-lint-ignore no-explicit-any
      const parsed = parseJson(answer) as any;
      return json({ items: Array.isArray(parsed?.items) ? parsed.items : [] });
    }

    // ---------------------------------------------------------------- legend / schedule images
    if (!isOwner) return json({ error: 'Only the owner can use AI reading' }, 403);
    const { images } = body;
    if (!Array.isArray(images) || images.length < 1 || images.length > 8) return json({ error: 'Send 1 to 8 images' }, 400);
    const { count } = await admin.from('plan_ai_pages').select('id', { count: 'exact', head: true })
      .eq('company_id', company_id).gte('created_at', since);
    if ((count ?? 0) >= DAILY * 3) return json({ error: 'Daily AI limit reached. Try again tomorrow.' }, 429);
    let answer = '';
    if (PROVIDER === 'openai') {
      const content = [
        ...images.map((b: string) => ({ type: 'input_image', image_url: `data:image/jpeg;base64,${b}`, detail: 'high' })),
        { type: 'input_text', text: IMAGE_PROMPT },
      ];
      const job = await openaiStart(content, true);
      // Small request: wait for it here (up to ~2 minutes).
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const out = await openaiGet(job.id);
        if (out.status === 'completed' || out.status === 'incomplete') { answer = openaiText(out); break; }
        if (['failed', 'cancelled'].includes(out.status)) throw new Error(out.error?.message ?? out.status);
      }
      if (!answer) return json({ error: 'AI took too long, try fewer pages' }, 504);
    } else {
      answer = await claude([
        ...images.map((b: string) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b } })),
        { type: 'text', text: IMAGE_PROMPT },
      ], 16000);
    }
    return json({ result: parseJson(answer) });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
Deno.serve((req) => meter.run({}, () => handle(req)));
