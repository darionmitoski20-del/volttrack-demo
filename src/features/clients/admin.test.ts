import { describe, expect, it, vi } from 'vitest';
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('@/lib/supabase', () => ({ supabase: {}, errorMessage: String }));
const { adLink, byWeek, bySource, callDay, callsToday, canWrite, emailsCsv, mainReason, steps, waiting } = await import('./admin');

const row = { id: '1', email: 'mike@johnsonelectric.com', role: 'owner' as const, visits: 2, first_at: '2026-12-28T15:00:00Z', last_at: '2026-12-30T15:00:00Z', opted_out: false, phone: null, phone_at: null, called: false, from: null, ad: null, stage: 'demo' as const };
const contact = { email: row.email, status: 'interested' as const, next_call: null as string | null, name: 'Mike', company: null, phone: null, notes: [] };

describe('demo emails', () => {
  it('writes only to people who have not paid and did not opt out', () => {
    expect(canWrite(row)).toBe(true);
    expect(canWrite({ ...row, stage: 'trial' })).toBe(true);
    expect(canWrite({ ...row, stage: 'paid' })).toBe(false);
    expect(canWrite({ ...row, opted_out: true })).toBe(false);
    expect(canWrite(row, { ...contact, status: 'not_interested' })).toBe(false);
  });
  it('shows who waits for a call, the newest first', () => {
    const a = { ...row, id: 'a', phone: '(201) 867-5309', phone_at: '2026-12-28T10:00:00Z' }, b = { ...a, id: 'b', phone_at: '2026-12-29T10:00:00Z' };
    expect(waiting([row, a, b, { ...a, id: 'c', called: true }]).map((e) => e.id)).toEqual(['b', 'a']);
  });
  it('makes a file a spreadsheet can open, without running anything typed by a visitor', () => {
    const csv = emailsCsv([row, { ...row, email: '=cmd()@x.com', opted_out: true }]).split('\r\n');
    expect(csv[0]).toBe('Email,Phone,Stage,Opened as,Visits,First visit,Last visit,Came from,Unsubscribed');
    expect(csv[1]).toBe('mike@johnsonelectric.com,,Only saw the demo,owner,2,2026-12-28,2026-12-30,,no');
    expect(emailsCsv([{ ...row, role: 'none' }])).toContain('Only left an email,did not open it');
    expect(csv[2]!.startsWith("'=cmd()@x.com")).toBe(true);
  });
});

describe('who to call today', () => {
  const now = '2026-12-31';
  it('puts a fresh number first, then the calls that are late, and leaves out later days', () => {
    const asked = { ...row, email: 'a@x.co', phone: '(201) 867-5309', phone_at: '2026-12-31T10:00:00Z' };
    const c = (email: string, next_call: string | null) => ({ ...contact, email, next_call });
    const list = callsToday([row, asked], [c('today@x.co', now), c('late@x.co', '2026-12-28'), c('later@x.co', '2027-01-02'), c('a@x.co', now), c('none@x.co', null)], now);
    expect(list.map((x) => x.email)).toEqual(['a@x.co', 'late@x.co', 'today@x.co']);
    expect(list[1]).toMatchObject({ late: true, why: '3 days late' });
  });
  it('says the day in words', () => {
    expect([callDay(now, now), callDay('2027-01-01', now), callDay('2027-01-04', now)]).toEqual(['Today', 'Tomorrow', 'Mon, Jan 4']);
  });
});

describe('from visitor to client', () => {
  const v = { week: '2026-12-28', from: 'facebook' as string | null, ad: 'payroll' as string | null, demo: true, phone: false, trial: false, usd: 0 };
  const list = [v, { ...v, trial: true, usd: 99 }, { ...v, from: 'google', ad: null, week: '2026-12-14' }, { ...v, from: null, ad: null, demo: false, phone: true }];
  it('counts each step', () => { expect(steps(list)).toEqual({ demo: 3, phone: 1, trial: 1, paid: 1, usd: 99, people: 4 }); });
  it('shows the place that brings money first', () => {
    expect(bySource(list).map((s) => s.label)).toEqual(['Facebook, payroll', 'Google', 'Not known, came before we counted']);
  });
  it('shows empty weeks too', () => { expect(byWeek(list, 4, '2027-01-03').map((w) => [w.week, w.people])).toEqual([['2026-12-28', 3], ['2026-12-21', 0], ['2026-12-14', 1], ['2026-12-07', 0]]); });
  it('makes a link for an ad', () => {
    expect(adLink('facebook', ' Payroll video! ', 'site')).toBe('https://volttracking.app/?utm_source=facebook&utm_campaign=payroll-video');
    expect(adLink('email', '', 'demo')).toBe('https://app.volttracking.app/app?utm_source=email');
  });
});

describe('why the AI costs this much', () => {
  it('names the biggest part and what one costs', () => {
    const d = { months: [], people: [], uses: [], kinds: [{ kind: 'plans', n: 6, usd: 15 }, { kind: 'ask_volt', n: 50, usd: 5 }] };
    expect(mainReason(d)).toMatch(/^75% is reading plans: 6 plans, about \$2\.50 each\./);
    expect(mainReason({ ...d, kinds: [] })).toBeNull();
  });
});
