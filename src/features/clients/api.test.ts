import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase', () => ({ supabase: {}, errorMessage: String }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }));
import { standing, type Client } from './admin';
import { day, usd } from './api';

const at = (d: string) => new Date(`${d}T12:00:00`).toISOString();
const client = (c: Partial<Client>) => ({ status: 'trial', locked: false, ends_at: null, locks_at: null, paid_until: null, ...c }) as Client;
afterEach(() => { vi.useRealTimers(); });

describe('client companies', () => {
  it('says where a company stands', () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00') });
    expect(standing(client({}))).toBe('Has not opened the app yet');
    expect(standing(client({ ends_at: at('2027-01-04') }))).toBe('9 days left');
    expect(standing(client({ ends_at: at('2026-12-27') }))).toBe('1 day left');
    expect(standing(client({ status: 'expired', ends_at: at('2026-12-25'), locks_at: at('2026-12-28') }))).toBe('Trial ended, turns off Dec 28');
    expect(standing(client({ status: 'expired', locked: true, paid_until: at('2026-12-01'), ends_at: at('2026-12-01'), locks_at: at('2026-12-08') }))).toBe('Payment late, app is off');
    expect(standing(client({ status: 'paid', ends_at: at('2027-01-13') }))).toBe('Paid until Jan 13, 2027');
    expect(standing(client({ status: 'off', locked: true }))).toBe('You turned it off');
  });
  it('writes money and dates', () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00') });
    expect([usd(199), usd(99.5), usd(1500)]).toEqual(['$199', '$99.50', '$1,500']);
    expect([day(at('2026-12-31')), day(null)]).toEqual(['Dec 31', '']);
  });
});
