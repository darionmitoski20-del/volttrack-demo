// Visit analytics for the demo (Microsoft Clarity), same project as the marketing website.
// Nothing loads until the project ID is filled in, or when this browser opted out (?notrack=1).
const ID: string = 'zxw70aag6e';

type Clarity = ((...args: unknown[]) => void) & { q?: unknown[] };
declare global { interface Window { clarity?: Clarity } }

const optedOut = () => {
  try {
    const v = new URLSearchParams(location.search).get('notrack');
    if (v === '1') localStorage.setItem('vt-notrack', '1');
    if (v === '0') localStorage.removeItem('vt-notrack');
    return localStorage.getItem('vt-notrack') === '1';
  } catch { return false; }
};

export function startTracking() {
  if (!ID || !import.meta.env.PROD || optedOut()) return;
  if (!window.clarity) {
    const c: Clarity = (...args) => { (c.q ??= []).push(args); };
    window.clarity = c;
  }
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.clarity.ms/tag/${ID}`;
  document.head.appendChild(s);
  window.clarity('set', 'area', 'demo app');
  // Name of the button or link that was pressed. Only its label, never what somebody typed.
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest('button');
    const label = (el?.getAttribute('aria-label') || el?.innerText || '').trim();
    const known = ['Clock in', 'Clock out', 'Request review', 'Approve all', 'Send to crew', 'Scan receipt', 'New bid', 'Invite employee', 'Submit this week', 'Save changes'];
    const hit = known.find((k) => label.startsWith(k));
    if (hit) track(hit.toLowerCase().replace(/ /g, '_'));
  });
}

export function track(event: string, key?: string, value?: string) {
  if (key && value) window.clarity?.('set', key, value);
  window.clarity?.('event', event);
}
