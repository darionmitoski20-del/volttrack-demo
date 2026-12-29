import { describe, expect, it, vi } from 'vitest';
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('@/lib/supabase', () => ({ supabase: {}, errorMessage: String }));
const { canWrite, emailsCsv, waiting } = await import('./admin');

const row = { id: '1', email: 'mike@johnsonelectric.com', role: 'owner' as const, visits: 2, first_at: '2026-12-28T15:00:00Z', last_at: '2026-12-30T15:00:00Z', opted_out: false, phone: null, phone_at: null, called: false, stage: 'demo' as const };

describe('demo emails', () => {
  it('writes only to people who have not paid and did not opt out', () => {
    expect(canWrite(row)).toBe(true);
    expect(canWrite({ ...row, stage: 'trial' })).toBe(true);
    expect(canWrite({ ...row, stage: 'paid' })).toBe(false);
    expect(canWrite({ ...row, opted_out: true })).toBe(false);
  });
  it('shows who waits for a call, the newest first', () => {
    const a = { ...row, id: 'a', phone: '(201) 867-5309', phone_at: '2026-12-28T10:00:00Z' }, b = { ...a, id: 'b', phone_at: '2026-12-29T10:00:00Z' };
    expect(waiting([row, a, b, { ...a, id: 'c', called: true }]).map((e) => e.id)).toEqual(['b', 'a']);
  });
  it('makes a file a spreadsheet can open, without running anything typed by a visitor', () => {
    const csv = emailsCsv([row, { ...row, email: '=cmd()@x.com', opted_out: true }]).split('\r\n');
    expect(csv[0]).toBe('Email,Phone,Stage,Opened as,Visits,First visit,Last visit,Unsubscribed');
    expect(csv[1]).toBe('mike@johnsonelectric.com,,Only saw the demo,owner,2,2026-12-28,2026-12-30,no');
    expect(emailsCsv([{ ...row, role: 'none' }])).toContain('Only left an email,did not open it');
    expect(csv[2]!.startsWith("'=cmd()@x.com")).toBe(true);
  });
});
