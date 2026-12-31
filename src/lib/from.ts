// Where a visitor first came from: Facebook, Google, an ad. Kept on this device and sent only together with
// the email he gives for the demo, so the administrator sees which ads bring clients. The website has the same rules (from.js).
const KEY = 'vt-from';
export interface From { from: string; ad: string | null }

const ALIAS: Record<string, string> = { fb: 'facebook', meta: 'facebook', ig: 'instagram', adwords: 'google-ads', googleads: 'google-ads', yt: 'youtube', newsletter: 'email' };
const SITES: [RegExp, string][] = [
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'], [/(^|\.)instagram\.com$/, 'instagram'], [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)google\.[a-z.]+$/, 'google'], [/(^|\.)tiktok\.com$/, 'tiktok'], [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'], [/(^|\.)bing\.com$/, 'bing'], [/^(t\.co|x\.com|twitter\.com)$/, 'x'],
];
const clean = (v: string | null) => (v ?? '').toLowerCase().replace(/[^a-z0-9 ._-]+/g, ' ').trim().slice(0, 40);

/** Reads the address and the page he came from. "direct" when neither says anything. */
export function readFrom(search: string, referrer: string): From {
  const q = new URLSearchParams(search);
  const ad = clean(q.get('ad') || q.get('utm_campaign')) || null;
  const named = clean(q.get('from') || q.get('utm_source'));
  if (named) {
    const s = ALIAS[named] ?? named;
    return { from: s === 'google' && /^(cpc|ppc|paid)/i.test(q.get('utm_medium') ?? '') ? 'google-ads' : s, ad };
  }
  if (q.has('gclid') || q.has('gbraid') || q.has('wbraid')) return { from: 'google-ads', ad };
  let host = '';
  try { host = new URL(referrer).hostname.replace(/^www\./, ''); } catch { /* no page before this one */ }
  const site = SITES.find(([re]) => re.test(host))?.[1];
  if (site) return { from: site, ad };
  if (q.has('fbclid')) return { from: 'facebook', ad };
  if (host && !/(^|\.)volttracking\.app$/.test(host) && host.includes('.')) return { from: clean(host), ad };
  return { from: 'direct', ad };
}

/** Called once when the app opens, before the address changes. The first place stays, unless it was only "direct". */
export function rememberFrom() {
  try {
    const now = readFrom(location.search, document.referrer), before = savedFrom();
    if (!before || (before.from === 'direct' && now.from !== 'direct')) localStorage.setItem(KEY, JSON.stringify(now));
  } catch { /* storage off: it is counted as not known */ }
}
export function savedFrom(): From | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as From | null; return v && typeof v.from === 'string' ? v : null; } catch { return null; }
}
