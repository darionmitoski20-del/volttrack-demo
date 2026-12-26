import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useCompanyContext } from './useCompanyContext';

/**
 * on / off     this phone gets alerts, or could
 * blocked      the person said no in the browser; only the browser settings can undo that
 * install      iPhone in Safari: alerts work only after "Add to Home Screen"
 * unsupported  this browser has no alerts
 */
export type PushState = 'loading' | 'on' | 'off' | 'blocked' | 'install' | 'unsupported';

const EVENT = 'vt-push';
const hasPush = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
// iPads say they are a Mac, so look for touch as well.
const isApplePhone = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function currentState(): Promise<PushState> {
  if (isApplePhone && !isInstalled()) return 'install';
  if (!hasPush) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON();
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys!.p256dh!, p_auth: json.keys!.auth!, p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

let savedFor = '';

export function usePushNotifications() {
  const { userId } = useCompanyContext();
  const [state, setState] = useState<PushState>('loading');

  useEffect(() => {
    let live = true;
    const read = () => { currentState().catch(() => 'unsupported' as const).then((s) => live && setState(s)); };
    read();
    window.addEventListener(EVENT, read);
    return () => { live = false; window.removeEventListener(EVENT, read); };
  }, []);

  // The alerts of a phone go to whoever is signed in on it now.
  useEffect(() => {
    if (state !== 'on' || !userId || savedFor === userId) return;
    savedFor = userId;
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => (s ? save(s) : undefined)).catch(() => { savedFor = ''; });
  }, [state, userId]);

  const subscribe = useCallback(async () => {
    // Ask first: iPhone allows the question only right after the tap.
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      window.dispatchEvent(new Event(EVENT));
      throw new Error('Alerts are not allowed for this app. Turn them on in your phone settings.');
    }
    const { data, error } = await supabase.functions.invoke('notify', { body: { action: 'key' } });
    if (error || !data?.key) throw new Error('Could not turn on alerts. Please try again.');
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
      ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(data.key as string) as BufferSource }));
    await save(sub);
    savedFor = userId;
    window.dispatchEvent(new Event(EVENT));
  }, [userId]);

  const unsubscribe = useCallback(async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
    savedFor = '';
    window.dispatchEvent(new Event(EVENT));
  }, []);

  return { state, subscribe, unsubscribe };
}
