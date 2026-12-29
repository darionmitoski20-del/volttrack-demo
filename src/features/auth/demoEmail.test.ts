import { beforeEach, describe, expect, it } from 'vitest';
import { betterEmail, saveEmail, savedEmail, validEmail } from './demoEmail';

describe('the email before the demo', () => {
  it('accepts real addresses', () => {
    for (const v of ['mike@johnsonelectric.com', ' Mike@Gmail.com ', 'a.b+c@sub.domain.co', 'o\'neil@x.io']) expect(validEmail(v), v).toBe(true);
  });
  it('refuses what cannot get an email', () => {
    for (const v of ['', 'mike', 'mike@', '@gmail.com', 'mike@gmail', 'mike gmail.com', 'a@b.c', 'mike@gmail..com', 'a@x.com, b@x.com', 'mike@-x.com']) expect(validEmail(v), v).toBe(false);
  });
  it('suggests the usual domain for a typo', () => {
    expect(betterEmail('mike@gmial.com')).toBe('mike@gmail.com');
    expect(betterEmail('Mike@gmal.com')).toBe('mike@gmail.com');
    expect(betterEmail('mike@gmail.co')).toBe('mike@gmail.com');
    expect(betterEmail('mike@yahooo.com')).toBe('mike@yahoo.com');
    expect(betterEmail('mike@outlok.com')).toBe('mike@outlook.com');
  });
  it('leaves good and company addresses alone', () => {
    for (const v of ['mike@gmail.com', 'mike@me.com', 'info@johnsonelectric.com', 'mike@volttracking.app', 'mike']) expect(betterEmail(v), v).toBeNull();
  });
});

describe('remembered on this device', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
  });
  it('is asked once, and can be changed', () => {
    expect(savedEmail()).toBeNull();
    saveEmail(' Mike@Gmail.com');
    expect(savedEmail()).toBe('mike@gmail.com');
    saveEmail(null);
    expect(savedEmail()).toBeNull();
  });
});
