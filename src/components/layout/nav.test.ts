import { describe, expect, it } from 'vitest';
import { navFor, mobileNavFor } from './nav';

const hasBids = (items: { to: string }[]) => items.some((i) => i.to === '/app/bids');
const hasBender = (items: { to: string }[]) => items.some((i) => i.to === '/me/bender');

describe('owner nav and the Bids setting', () => {
  it('shows Bids by default and when on', () => {
    expect(hasBids(navFor('owner'))).toBe(true);
    expect(hasBids(navFor('owner', { bidsEnabled: true }))).toBe(true);
  });

  it('hides Bids when the owner turned it off', () => {
    expect(hasBids(navFor('owner', { bidsEnabled: false }))).toBe(false);
    expect(hasBids(mobileNavFor('owner', { bidsEnabled: false }))).toBe(false);
  });

  it('does not change the employee menu', () => {
    expect(navFor('employee', { bidsEnabled: false })).toEqual(navFor('employee'));
  });
});

describe('employee nav and the Pipe Bender setting', () => {
  it('shows Pipe Bender by default and when on', () => {
    expect(hasBender(navFor('employee'))).toBe(true);
    expect(hasBender(navFor('employee', { benderEnabled: true }))).toBe(true);
  });

  it('hides Pipe Bender when the owner turned it off', () => {
    expect(hasBender(navFor('employee', { benderEnabled: false }))).toBe(false);
    expect(hasBender(mobileNavFor('employee', { benderEnabled: false }))).toBe(false);
  });

  it('does not change the owner menu', () => {
    expect(navFor('owner', { benderEnabled: false })).toEqual(navFor('owner'));
  });
});

describe('manager menu', () => {
  const crew = (perms?: string[] | null) => navFor('employee', { managerPerms: perms }).filter((i) => i.group === 'My crew').map((i) => i.to);
  it('is not there for a worker or for the owner', () => {
    expect(crew()).toEqual([]);
    expect(crew(null)).toEqual([]);
    expect(navFor('owner', { managerPerms: ['hours'] })).toEqual(navFor('owner'));
  });
  it('shows only what the owner switched on', () => {
    expect(crew([])).toEqual(['/me/crew']);
    expect(crew(['live', 'hours'])).toEqual(['/me/crew', '/me/crew/hours']);
    expect(crew(['live', 'hours', 'schedule'])).toEqual(['/me/crew', '/me/crew/hours', '/me/crew/schedule']);
  });
});
