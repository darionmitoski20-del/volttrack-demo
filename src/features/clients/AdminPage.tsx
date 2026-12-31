import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, LogOut, Plus, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { Logo } from '@/components/layout/Logo';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField, Input, Select } from '@/components/ui/form';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { ClientDetails } from './ClientDetails';
import { AiByCompany } from './AiCostDetails';
import { CallsToday, ContactBadge, ContactModal } from './Contacts';
import { DemoEmails } from './DemoEmails';
import { Funnel } from './Funnel';
import { Switch } from './Switch';
import { adminRpc, ago, cents, costly, setup, standing, stuck, useDesk, type AdminEvent, type Client, type Contact, type DemoEmail, type Overview, type Status, type TrialRequest, type Visitor } from './admin';
import { daysLeft, usd } from './api';

const STATUS: Record<Status, { label: string; tone: 'info' | 'success' | 'warning' | 'danger' }> = {
  trial: { label: 'Trial', tone: 'info' },
  paid: { label: 'Paid', tone: 'success' },
  expired: { label: 'Expired', tone: 'warning' },
  off: { label: 'Turned off', tone: 'danger' },
};

type Filter = 'all' | Status;
const doneOf = (c: Client) => setup(c.usage).filter((s) => s.done).length;

function Panel({ data: all, emails, contacts, visitors, load, signOut }: { data: Overview; emails: DemoEmail[]; contacts: Contact[]; visitors: Visitor[]; load: () => Promise<void>; signOut: () => Promise<void> }) {
  const { showToast } = useToast();
  // Real companies by default; the made-up ones can be shown for practice. The demo has only made-up ones.
  const [samples, setSamples] = useState(false);
  const data = useMemo(() => ({ ...all, clients: all.clients.filter((c) => all.demo || c.sample === samples) }), [all, samples]);
  const [adding, setAdding] = useState(false);
  const [approving, setApproving] = useState<TrialRequest | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [find, setFind] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [asking, setAsking] = useState<Client | null>(null);
  const [news, setNews] = useState(false);
  const [spent, setSpent] = useState(false);
  const [person, setPerson] = useState<string | null>(null);
  const about = (email: string) => contacts.find((c) => c.email === email.toLowerCase());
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
  // Trials that end soon first, then the ones that stopped in the middle of setting up.
  const calls = useMemo(() => [...soon, ...data.clients.filter((c) => !soon.includes(c) && stuck(c))], [soon, data.clients]);
  const shown = data.clients.filter((c) => (filter === 'all' || c.status === filter)
    && `${c.company} ${c.contact} ${c.email} ${c.phone ?? ''}`.toLowerCase().includes(find.trim().toLowerCase()));
  const opened = data.clients.find((c) => c.id === openId) ?? null;
  const lead = (email: string) => all.requests.find((r) => r.email.toLowerCase() === email);
  const who = (email: string) => about(email)?.company || about(email)?.name || lead(email)?.company || lead(email)?.name || email;
  const phoneOf = (email: string) => about(email)?.phone ?? lead(email)?.phone ?? emails.find((e) => e.email === email)?.phone ?? null;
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

        {samples && <p className="rounded-xl bg-navy-100 px-4 py-3 text-sm text-navy-800">Examples for practice. These companies are made up and start over each morning.</p>}

        {!all.demo && !samples && <CallsToday emails={emails} contacts={contacts} open={setPerson} />}

        <Card className="grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-3 lg:grid-cols-5">
          {([['On trial', count('trial')], ['Paying', count('paid')], ['Received this month', usd(samples ? 0 : data.month_income)], ['Monthly plans', usd(monthly)]] as const).map(([label, value]) => (
            <div key={label}><p className="text-sm text-ink-muted">{label}</p><p className="mt-0.5 text-2xl font-semibold tabular-nums text-ink">{value}</p></div>
          ))}
          <button type="button" onClick={() => setSpent(true)} className="text-left"><span className="block text-sm text-ink-muted underline underline-offset-4">AI cost this month</span><span className="mt-0.5 block text-2xl font-semibold tabular-nums text-ink">{cents(data.clients.reduce((n, c) => n + c.ai.month, 0))}</span></button>
        </Card>

        {!samples && data.requests.length > 0 && (
          <section aria-label="New requests">
            <h2 className="mb-2 text-base font-semibold text-ink">New requests</h2>
            <Card className="divide-y divide-navy-100">
              {data.requests.map((r) => <RequestRow key={r.id} r={r} busy={busy === r.id} contact={about(r.email)} open={all.demo ? undefined : () => setPerson(r.email.toLowerCase())}
                approve={() => all.demo ? void act(r.id, 'admin_approve', { p_lead: r.id }, `${r.company || r.name} can start.`) : setApproving(r)}
                dismiss={() => act(r.id, 'admin_dismiss', { p_lead: r.id }, 'Request removed')} />)}
            </Card>
          </section>
        )}

        {calls.length > 0 && (
          <section aria-label="Needs a call">
            <h2 className="mb-2 text-base font-semibold text-ink">Needs a call</h2>
            <Card className="divide-y divide-navy-100">
              {calls.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <button type="button" onClick={() => setOpenId(c.id)} className="min-w-0 text-left">
                    <p className="truncate font-medium text-ink">{c.company}</p>
                    <p className="text-sm text-ink-muted">{[standing(c), stuck(c)].filter(Boolean).join('. ')}</p>
                  </button>
                  {c.phone && <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="shrink-0 rounded-xl border border-navy-100 px-3 py-2.5 text-sm text-ink hover:bg-navy-50">Call {c.contact.split(' ')[0]}</a>}
                </div>
              ))}
            </Card>
          </section>
        )}

        <section aria-label="Companies">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-ink">{samples ? 'Example companies' : 'Companies'}</h2>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              {!all.demo && !samples && <Button variant="primary" onClick={() => setAdding(true)} icon={<Plus className="h-4 w-4" aria-hidden />}>Add a company</Button>}
              <div className="relative min-w-[12rem] flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-ink-subtle" aria-hidden />
              <Input aria-label="Find a company" placeholder="Find a company" value={find} onChange={(e) => setFind(e.target.value)} className="pl-10" />
              </div>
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
              <div className="hidden grid-cols-[1.7fr_1.5fr_.8fr_.6fr_.9fr_.9fr_auto] gap-4 border-b border-navy-100 px-5 py-3 text-sm text-ink-muted lg:grid">
                <span>Company</span><span>Status</span><span>Plan</span><span>Set up</span><span>AI this month</span><span>Last opened</span><span className="w-24">App</span>
              </div>
              <ul className="divide-y divide-navy-100">
                {shown.map((c) => (
                  <li key={c.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-5 py-4 hover:bg-navy-50 lg:grid-cols-[1.7fr_1.5fr_.8fr_.6fr_.9fr_.9fr_auto]">
                    <button type="button" onClick={() => setOpenId(c.id)} className="min-w-0 text-left">
                      <span className="block truncate font-medium text-ink underline-offset-4 hover:underline">{c.company}</span>
                      <span className="block truncate text-sm text-ink-muted">{c.contact}</span>
                    </button>
                    <span className="order-3 col-span-2 flex flex-wrap items-center gap-x-2 gap-y-1 lg:order-none lg:col-span-1">
                      <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
                      <span className="text-sm text-ink-muted">{standing(c)}</span>
                    </span>
                    <span className="order-4 col-span-2 text-sm text-ink-muted lg:hidden">
                      <span className="capitalize">{c.plan}</span>, {c.workers === 1 ? '1 worker' : `${c.workers} workers`}, {c.last_seen_at ? `opened ${ago(c.last_seen_at).toLowerCase()}` : 'not opened yet'}<br />
                      Set up {doneOf(c)} of 5, AI <span className={cn(costly(c) && 'font-medium text-red-700')}>{cents(c.ai.month)}</span> this month
                    </span>
                    <span className="hidden text-sm lg:block"><span className="block capitalize text-ink">{c.plan}</span><span className="block text-ink-muted">{c.workers === 1 ? '1 worker' : `${c.workers} workers`}</span></span>
                    <span className="hidden text-sm tabular-nums text-ink lg:block">{doneOf(c)} of 5</span>
                    <span className={cn('hidden text-sm tabular-nums lg:block', costly(c) ? 'font-medium text-red-700' : 'text-ink')}>{cents(c.ai.month)}</span>
                    <span className="hidden text-sm text-ink lg:block">{ago(c.last_seen_at)}</span>
                    <span className="order-2 lg:order-none lg:w-24"><Switch on={!c.locked} disabled={busy === c.id} label={`App for ${c.company}`} onChange={() => setAsking(c)} /></span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>

        {!all.demo && !samples && <Funnel list={visitors} />}

        {!all.demo && !samples && <DemoEmails list={emails} contacts={contacts} act={act} busy={busy} />}

        {!all.demo && <button type="button" onClick={() => { setSamples((v) => !v); setFilter('all'); setFind(''); }} className="rounded-xl py-3 text-sm font-medium text-ink underline underline-offset-4">{samples ? 'Back to real companies' : 'Show example companies'}</button>}
      </main>

      {spent && <AiByCompany clients={data.clients} open={(id) => { setSpent(false); setOpenId(id); }} onClose={() => setSpent(false)} />}
      {person && <ContactModal key={person} email={person} title={who(person)} phone={phoneOf(person)} contact={about(person)} act={act} busy={busy} onClose={() => setPerson(null)} />}
      {adding && <AddCompany onClose={() => setAdding(false)} busy={busy === 'add'} add={(v) => act('add', 'admin_add_client', v, 'Company added. The email with their link is on its way.')} />}
      <ConfirmDialog
        open={!!approving}
        title={`Approve ${approving?.company || approving?.name}?`}
        message={`This opens their company and emails the link to ${approving?.email}. Their 14 days start when they open it.`}
        confirmLabel="Approve and send"
        tone="success"
        loading={!!approving && busy === approving.id}
        onCancel={() => setApproving(null)}
        onConfirm={async () => { const r = approving!; if (await act(r.id, 'admin_approve', { p_lead: r.id }, `The link is on its way to ${r.email}`)) setApproving(null); }}
      />
      {opened && <ClientDetails c={opened} demo={opened.sample} contact={about(opened.email)} busy={busy} act={act} onSwitch={() => setAsking(opened)} onClose={() => setOpenId(null)} />}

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

function AddCompany({ onClose, busy, add }: { onClose: () => void; busy: boolean; add: (v: Record<string, unknown>) => Promise<boolean> }) {
  const [v, setV] = useState({ p_company: '', p_name: '', p_email: '', p_phone: '', p_plan: 'starter' });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((o) => ({ ...o, [k]: e.target.value }));
  return (
    <Modal open onClose={onClose} title="Add a company">
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await add(v)) onClose(); }}>
        <FormField label="Company" htmlFor="n-co" required><Input id="n-co" required value={v.p_company} onChange={set('p_company')} /></FormField>
        <FormField label="Owner's name" htmlFor="n-na" required><Input id="n-na" required value={v.p_name} onChange={set('p_name')} /></FormField>
        <FormField label="Email" htmlFor="n-em" required hint="Their private link goes here right away."><Input id="n-em" type="email" required value={v.p_email} onChange={set('p_email')} /></FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Phone" htmlFor="n-ph"><Input id="n-ph" type="tel" value={v.p_phone} onChange={set('p_phone')} /></FormField>
          <FormField label="Plan" htmlFor="n-pl"><Select id="n-pl" value={v.p_plan} onChange={set('p_plan')}><option value="starter">Starter, $99</option><option value="pro">Pro, $199</option><option value="business">Business, $399</option></Select></FormField>
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Add and send link</Button></div>
      </form>
    </Modal>
  );
}

function RequestRow({ r, busy, contact, open, approve, dismiss }: { r: TrialRequest; busy: boolean; contact?: Contact; open?: () => void; approve: () => void; dismiss: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-medium text-ink">{open ? <button type="button" onClick={open} className="text-left underline-offset-4 hover:underline">{r.company || r.name}</button> : r.company || r.name}<ContactBadge contact={contact} /></p>
        <p className="break-words text-sm text-ink-muted">{[r.name, r.email, r.phone].filter(Boolean).join(', ')}</p>
        <p className="text-sm text-ink-muted">{[r.crew && (/[a-z]/i.test(r.crew) ? r.crew : `${r.crew} electricians`), r.plan ? `${r.plan} plan` : 'no plan chosen', ago(r.created_at).toLowerCase()].filter(Boolean).join(', ')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {open && <Button variant="secondary" onClick={open}>Notes</Button>}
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

/** Opened with ?setup=<one-time code>. */
function ChoosePassword({ error, code, save }: { error: string | null; code: string; save: (code: string, password: string) => Promise<boolean> }) {
  const [one, setOne] = useState('');
  const [two, setTwo] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (one.length < 10) { setWrong('Use at least 10 characters.'); return; }
    if (one !== two) { setWrong('The two passwords are not the same.'); return; }
    setWrong(null);
    setBusy(true);
    if (await save(code, one)) window.history.replaceState(null, '', window.location.pathname);
    else setBusy(false);
  };
  return (
    <div className="flex min-h-screen flex-col bg-navy-900 px-5 py-6">
      <Logo />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-7 shadow-pop">
          <h1 className="text-2xl font-semibold text-ink">Choose your password</h1>
          <p className="text-sm text-ink-muted">It protects your real clients. Your user name stays <b className="text-ink">admin</b>.</p>
          <input type="text" name="username" autoComplete="username" value="admin" readOnly hidden />
          <FormField label="New password" htmlFor="set-one" hint="At least 10 characters."><Input id="set-one" type="password" autoComplete="new-password" value={one} onChange={(e) => setOne(e.target.value)} /></FormField>
          <FormField label="Once more" htmlFor="set-two"><Input id="set-two" type="password" autoComplete="new-password" value={two} onChange={(e) => setTwo(e.target.value)} /></FormField>
          {(wrong ?? error) && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{wrong ?? error}</p>}
          <Button type="submit" variant="primary" size="lg" fullWidth loading={busy}>Save and open</Button>
        </form>
      </main>
    </div>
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
  const { session, data, emails, contacts, visitors, refused, error, load, signIn, setPassword, signOut } = useDesk();
  const [setup, setSetup] = useState(() => new URLSearchParams(window.location.search).get('setup'));
  useEffect(() => {
    const before = document.title;
    document.title = 'Admin | VoltTracking';
    const m = document.createElement('meta');
    m.name = 'robots'; m.content = 'noindex, nofollow';
    document.head.appendChild(m);
    return () => { document.title = before; m.remove(); };
  }, []);

  if (session === undefined) return <FullPageSpinner />;
  if (setup) return <ChoosePassword error={error} code={setup} save={async (c, p) => { const ok = await setPassword(c, p); if (ok) setSetup(null); return ok; }} />;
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
  return <ToastProvider><Panel data={data} emails={emails} contacts={contacts} visitors={visitors} load={load} signOut={signOut} /></ToastProvider>;
}
