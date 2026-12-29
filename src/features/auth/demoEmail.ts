// The email a visitor gives before the demo opens. Kept on this device, so he is asked once.
const KEY = 'volttrack-demo-email';

/** The server does not take this address. */
export class BadEmail extends Error {}

export const cleanEmail = (v: string) => v.trim().toLowerCase();
export const validEmail = (v: string) => /^[^\s@,;<>"]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(cleanEmail(v)) && v.trim().length <= 200;

export function savedEmail(): string | null {
  try { const v = localStorage.getItem(KEY); return v && validEmail(v) ? v : null; } catch { return null; }
}
export function saveEmail(v: string | null) {
  try { if (v) localStorage.setItem(KEY, cleanEmail(v)); else localStorage.removeItem(KEY); } catch { /* storage off: he is asked again next time */ }
}

const COMMON = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'comcast.net', 'verizon.net', 'optonline.net', 'live.com', 'msn.com', 'me.com'];

/** One wrong, missing, extra or swapped letter. */
function near(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** "mike@gmial.com" gives "mike@gmail.com". Null when nothing looks wrong. */
export function betterEmail(v: string): string | null {
  const [name, domain] = cleanEmail(v).split('@');
  if (!name || !domain || COMMON.includes(domain)) return null;
  const fix = COMMON.find((d) => near(domain, d));
  return fix ? `${name}@${fix}` : null;
}
