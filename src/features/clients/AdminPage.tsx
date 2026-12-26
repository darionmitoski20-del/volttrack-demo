import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, LogOut, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { Logo } from '@/components/layout/Logo';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField, Input } from '@/components/ui/form';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { ClientDetails } from './ClientDetails';
import { Switch } from './Switch';
import { adminRpc, ago, standing, useDesk, type AdminEvent, type Client, type Overview, type Status, type TrialRequest } from './admin';
import { daysLeft, usd } from './api';

const STATUS: Record<Status, { label: string; tone: 'info' | 'success' | 'warning' | 'danger' }> = {
  trial: { label: 'Trial', tone: 'info' },
  paid: { label: 'Paid', tone: 'success' },
  expired: { label: 'Expired', tone: 'warning' },
  off: { label: 'Turned off', tone: 'danger' },
};

type Filter = 'all' | Status;

function Panel({ data, load, signOut }: { data: Overview; load: () => Promise<void>; signOut: () => Promise<void> }) {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<Filter>('all');
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [asking, setAsking] = useState<Client | null>(null);
  const [news, setNews] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  /** Runs one change on the server, then shows the fresh state. */
  const act = async (key: string, name: string, args: Record<string, unknown>, done: string): Promise<boolean> => {
    setBusy(key);
    try {
      await adminRpc(name, args);
      await load();
      showToast('Done', done);
      return true;
    } catch (e) {
      showToast('Not saved', errorMessage(e));
      return false;
    } finally { setBusy(null); }
  };

  const count = (s: Status) => data.clients.filter((c) => c.status === s).length;
  const monthly = data.clients.filter((c) => c.status === 'paid').reduce((n, c) => n + c.price, 0);
  const soon = useMemo(() => data.clients
    .filter((c) => !c.locked && c.ends_at && ((c.status === 'trial' && daysLeft(c.ends_at) <= 3) || c.status === 'expired'))
    .sort((a, b) => a.ends_at!.localeCompare(b.ends_at!)), [data.clients]);
  const shown = data.clients.filter((c) => (filter === 'all' || c.status === filter)
    && `${c.company} ${c.contact} ${c.email} ${c.phone ?? ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const opened = data.clients.find((c) => c.id === openId) ?? null;
  const timeOver = asking && asking.status !== 'off' ? true : !!asking?.locks_at && new Date(asking.locks_at) < new Date();

  const tabs: { id: Filter; label: string; n: number }[] = [
    { id: 'all', label: 'All', n: data.clients.length },
    ...(['trial', 'paid', 'expired', 'off'] as const).map((s) => ({ id: s, label: STATUS[s].label, n: count(s) })),
  ];

  return (
    <div className="min-h-screen bg-navy-50">
      <header className="sticky top-0 z-30 bg-navy-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-3"><Logo /><span className="hidden text-sm text-navy-300 sm:inline">Admin</span></div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setNews(true)} aria-label={`Activity, ${data.unread} new`} className="relative rounded-xl p-3 text-navy-200 hover:bg-navy-800 hover:text-white">
              <Bell className="h-5 w-5" />
              {data.unread > 0 && <span className="absolute right-1 top-1 min-w-[1.15rem] rounded-full bg-volt-500 px-1 text-center text-xs font-semibold text-navy-900">{data.unread}</span>}
            </button>
            <button type="button" onClick={() => void signOut()} aria-label="Sign out" className="rounded-xl p-3 text-navy-200 hover:bg-navy-800 hover:text-white"><LogOut className="h-5 w-5" /></button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-16 pt-5 lg:px-6 lg:pt-6">
        {data.demo && <p className="rounded-xl bg-navy-100 px-4 py-3 text-sm text-navy-800">This is the demo. The companies are made up, real requests from the website are not shown, no emails go out, and everything starts over each morning.</p>}

        <Card className="grid grid-cols-2 gap-y-5 p-5 sm:grid-cols-4">
          {([['On trial', count('trial')], ['Paying', count('paid')], ['Received this month', usd(data.month_income)], ['Monthly plans', usd(monthly)]] as const).map(([label, value]) => (
            <div key={label}><p className="text-sm text-ink-muted">{label}</p><p className="mt-0.5 text-2xl font-semibold tabular-nums text-ink">{value}</p></div>
          ))}
        </Card>

        {data.requests.length > 0 && (
          <section aria-label="New requests">
            <h2 className="mb-2 text-base font-semibold text-ink">New requests</h2>
            <Card className="divide-y divide-navy-100">
              {data.requests.map((r) => <RequestRow key={r.id} r={r} busy={busy === r.id}
                approve={() => act(r.id, 'admin_approve', { p_lead: r.id }, `${r.company || r.name} can start. Send them their link.`)}
                dismiss={() => act(r.id, 'admin_dismiss', { p_lead: r.id }, 'Request removed')} />)}
            </Card>
          </section>
        )}

        {soon.length > 0 && (
          <section aria-label="Needs a call">
            <h2 className="mb-2 text-base font-semibold text-ink">Needs a call</h2>
            <Card className="divide-y divide-navy-100">
              {soon.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <button type="button" onClick={() => setOpenId(c.id)} className="min-w-0 text-left">
                    <p className="truncate font-medium text-ink">{c.company}</p>
                    <p className="text-sm text-ink-muted">{standing(c)}</p>
                  </button>
                  {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="shrink-0 rounded-xl border border-navy-100 px-3 py-2.5 text-sm text-ink hover:bg-navy-50">Call {c.contact.split(' ')[0]}</a>}
                </div>
              ))}
            </Card>
          </section>
        )}

        <section aria-label="Companies">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">Companies</h2>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-ink-subtle" aria-hidden />
              <Input aria-label="Find a company" placeholder="Find a company" value={find} onChange={(e) => setFind(e.target.value)} className="pl-10" />
            </div>
          </div>
          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Show">
            {tabs.map((t) => (
              <button key={t.id} type="button" aria-pressed={filter === t.id} onClick={() => setFilter(t.id)}
                className={cn('h-10 shrink-0 rounded-xl px-3.5 text-sm', filter === t.id ? 'bg-navy-900 font-medium text-white' : 'border border-navy-100 bg-white text-ink hover:bg-navy-100')}>
                {t.label} <span className={cn('tabular-nums', filter === t.id ? 'text-navy-200' : 'text-ink-muted')}>{t.n}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <Card className="px-5 py-10 text-center text-sm text-ink-muted">{data.clients.length ? 'No company matches.' : 'No companies yet. Approve a request and it shows up here.'}</Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="hidden grid-cols-[2fr_1.6fr_.8fr_.7fr_1fr_auto] gap-4 border-b border-navy-100 px-5 py-3 text-sm text-ink-muted lg:grid">
                <span>Company</span><span>Status</span><span>Plan</span><span>Workers</span><span>Last opened</span><span className="w-24">App</span>
              </div>
              <ul className="divide-y divide-navy-100">
                {shown.map((c) => (
                  <li key={c.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-4 hover:bg-navy-50 lg:grid-cols-[2fr_1.6fr_.8fr_.7fr_1fr_auto]">
                    <button type="button" onClick={() => setOpenId(c.id)} className="min-w-0 text-left">
                      <span className="block truncate font-medium text-ink underline-offset-4 hover:underline">{c.company}</span>
                      <span className="block truncate text-sm text-ink-muted">{c.contact}</span>
                    </button>
                    <span className="order-3 col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 lg:order-none lg:col-span-1">
                      <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                      <span className="text-sm text-ink-muted">{standing(c)}</span>
                    </span>
                    <span className="order-4 col-span-2 text-sm text-ink-muted lg:hidden">
                      <span className="capitalize">{c.plan}</span>, {c.workers === 1 ? '1 worker' : `${c.workers} workers`}, {c.last_seen_at ? `opened ${ago(c.last_seen_at).toLowerCase()}` : 'not opened yet'}
                    </span>
                    <span className="hidden text-sm capitalize text-ink lg:block">{c.plan}</span>
                    <span className="hidden text-sm tabular-nums text-ink lg:block">{c.workers}</span>
                    <span className="hidden text-sm text-ink lg:block">{ago(c.last_seen_at)}</span>
                    <span className="order-2 lg:order-none lg:w-24"><Switch on={!c.locked} disabled={busy === c.id} label={`App for ${c.company}`} onChange={() => setAsking(c)} /></span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </main>

      {opened && <ClientDetails c={opened} demo={data.demo} busy={busy} act={act} onSwitch={() => setAsking(opened)} onClose={() => setOpenId(null)} />}

      <ConfirmDialog
        open={!!asking}
        title={asking?.locked ? `Turn on ${asking.company}?` : `Turn off ${asking?.company}?`}
        message={asking?.locked
          ? (timeOver ? 'Their time is over, so this gives them 7 more days. The whole crew can work again right away.' : 'The whole crew can work again right away.')
          : 'The owner sees how to pay and contact you. The crew is told to talk to their boss. Nothing is deleted.'}
        confirmLabel={asking?.locked ? 'Turn on' : 'Turn off'}
        tone={asking?.locked ? 'success' : 'danger'}
        loading={!!asking && busy === asking.id}
        onCancel={() => setAsking(null)}
        onConfirm={async () => {
          const c = asking!;
          if (await act(c.id, 'admin_set_access', { p_account: c.id, p_on: c.locked }, `${c.company} is ${c.locked ? 'on' : 'off'}`)) setAsking(null);
        }}
      />
      {news && <News events={data.events} demo={data.demo} onClose={() => { setNews(false); if (data.unread) void adminRpc('admin_mark_read').then(load).catch(() => undefined); }} />}
    </div>
  );
}

function RequestRow({ r, busy, approve, dismiss }: { r: TrialRequest; busy: boolean; approve: () => void; dismiss: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
      <div className="min-w-0">
        <p className="font-medium text-ink">{r.company || r.name}</p>
        <p className="break-words text-sm text-ink-muted">{[r.name, r.email, r.phone].filter(Boolean).join(', ')}</p>
        <p className="text-sm text-ink-muted">{[r.crew && `${r.crew} electricians`, r.plan ? `${r.plan} plan` : 'no plan chosen', ago(r.created_at).toLowerCase()].filter(Boolean).join(', ')}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={busy} onClick={dismiss} icon={<X className="h-4 w-4" aria-hidden />}>Remove</Button>
        <Button variant="primary" loading={busy} onClick={approve} icon={<Check className="h-4 w-4" aria-hidden />}>Approve</Button>
      </div>
    </div>
  );
}

function News({ events, demo, onClose }: { events: AdminEvent[]; demo: boolean; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="Activity">
      {events.length === 0 && <p className="text-sm text-ink-muted">Nothing has happened yet.</p>}
      <ul className="-my-3 divide-y divide-navy-100">
        {events.map((e) => (
          <li key={e.id} className="py-3">
            <p className={cn('text-ink', !e.read_at && e.audience === 'admin' && 'font-semibold')}>{e.title}</p>
            {e.message && <p className="mt-0.5 text-sm text-ink-muted">{e.message}</p>}
            <p className="mt-0.5 text-sm text-ink-muted">{ago(e.created_at)}{e.audience === 'client' ? `, reminder for the client${demo ? ' (not sent in the demo)' : ''}` : ''}</p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function Door({ error, signIn }: { error: string | null; signIn: (user: string, password: string) => Promise<void> }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await signIn(user, password);
    setBusy(false);
  };
  return (
    <div className="flex min-h-screen flex-col bg-navy-900 px-5 py-6">
      <Logo />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-7 shadow-pop">
          <h1 className="text-2xl font-semibold text-ink">Admin</h1>
          <FormField label="User name" htmlFor="desk-user"><Input id="desk-user" autoComplete="username" autoCapitalize="none" autoCorrect="off" required value={user} onChange={(e) => setUser(e.target.value)} /></FormField>
          <FormField label="Password" htmlFor="desk-pass"><Input id="desk-pass" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></FormField>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>Sign in</Button>
        </form>
      </main>
    </div>
  );
}

export default function AdminPage() {
  const { session, data, refused, error, load, signIn, signOut } = useDesk();
  useEffect(() => {
    const before = document.title;
    document.title = 'Admin | VoltTracking';
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => { document.title = before; m.remove(); };
  }, []);

  if (session === undefined) return <FullPageSpinner />;
  if (!session || refused) return <Door error={error} signIn={signIn} />;
  if (!data) {
    if (!error) return <FullPageSpinner />;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-navy-50 p-6 text-center">
        <p role="alert" className="text-ink">{error}</p>
        <Button variant="primary" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }
  return <ToastProvider><Panel data={data} load={load} signOut={signOut} /></ToastProvider>;
}
