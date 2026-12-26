// Visit analytics for the demo (Google Analytics 4), same measurement ID as the marketing website.
// Nothing loads until the measurement ID (G-...) is filled in, or when this browser opted out (?notrack=1).
const ID: string = 'G-1LV3B0E2KH';

declare global { interface Window { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void } }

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
  // Only the app's own pages. A company's private link (/c/...) or any other path is never sent to Google.
  if (!['', 'app', 'me', 'signin'].includes(location.pathname.split('/')[1] ?? '')) return;
  const layer = (window.dataLayer ??= []);
  // Google's tag only understands the real `arguments` object, not an array.
  // eslint-disable-next-line prefer-rest-params
  window.gtag = function () { layer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', ID, { area: 'demo app' });
  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
  document.head.appendChild(s);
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
  window.gtag?.('event', event, { area: 'demo app', ...(key && value ? { [key]: value } : {}) });
}
