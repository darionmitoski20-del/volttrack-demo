// VoltTracking: how people of a real client company get in.
//
//   { action: 'find',  token, name }               -> { known, pin }   is this name already on the link?
//   { action: 'enter', token, name, pin }          -> { token_hash }   somebody we know, with the right PIN
//   { action: 'join',  token, name, pin, email? }  -> { token_hash }   somebody new
//
// The app turns token_hash into a normal session (auth.verifyOtp). Every person has one login behind the scenes, so
// hours stay with them on a new phone and the owner can use a phone and a computer at once. No email is sent.
// PINs are checked and counted in the database (migration 0073).
// Deploy with "Verify JWT" OFF: people have no session yet when they call it.

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw error;
    return data;
  };
  const ticket = async (userId: string) => {
    const { data: u, error } = await db.auth.admin.getUserById(userId);
    if (error || !u.user?.email) throw error ?? new Error('login without an address');
    const { data, error: e } = await db.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
    if (e) throw e;
    return json({ token_hash: data.properties.hashed_token });
  };
  try {
    const b = await req.json().catch(() => ({}));
    const token = str(b.token, 100), name = str(b.name, 80), pin = str(b.pin, 10), email = str(b.email, 200);
    if (!token || !name) return json({ error: 'Please enter your name.' }, 400);
    const found = await rpc('client_find', { p_token: token, p_name: name });
    if (!found) return json({ error: 'This link does not work. Ask your company for a new one.' }, 404);
    if (b.action === 'find') return json(found);

    if (b.action === 'enter') {
      const r = await rpc('client_enter', { p_token: token, p_name: name, p_pin: pin });
      if (r.error) return json({ error: r.error }, 400);
      return await ticket(r.user_id);
    }

    if (b.action === 'join') {
      if (found.known) return json({ error: 'This name is already used. Enter your PIN.' }, 400);
      if (!/^\d{4}$/.test(pin)) return json({ error: 'The PIN has 4 digits.' }, 400);
      const { data: u, error } = await db.auth.admin.createUser({
        email: `${crypto.randomUUID()}@people.volttracking.example`, password: crypto.randomUUID() + crypto.randomUUID(),
        email_confirm: true, user_metadata: { full_name: name },
      });
      if (error) throw error;
      let r: { error?: string; user_id?: string };
      try {
        r = await rpc('client_add_person', { p_token: token, p_name: name, p_pin: pin, p_email: email, p_user: u.user.id });
      } catch (e) {
        await db.auth.admin.deleteUser(u.user.id);
        throw e;
      }
      if (r.error) { await db.auth.admin.deleteUser(u.user.id); return json({ error: r.error }, 400); }
      return await ticket(u.user.id);
    }
    return json({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'Could not open the app. Please try again.' }, 500);
  }
}
Deno.serve(handler);
