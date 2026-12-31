import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { CopyButton } from '@/components/ui/CopyButton';
import { FormField, Input, Select } from '@/components/ui/form';
import { adLink, byWeek, bySource, steps, weekName, type Steps, type Visitor } from './admin';
import { usd } from './api';

const COLS = [['demo', 'Demo'], ['phone', 'Number'], ['trial', 'Trial'], ['paid', 'Paid']] as const;

function Table({ first, rows }: { first: string; rows: (Steps & { key: string; label: string })[] }) {
  return (
    <table className="w-full text-sm">
      <thead><tr className="border-b border-navy-100 text-ink-muted"><th className="py-3 pl-5 text-left font-normal">{first}</th>{COLS.map(([k, l]) => <th key={k} className="px-1 py-3 text-right font-normal last:pr-5 sm:px-4">{l}</th>)}</tr></thead>
      <tbody className="divide-y divide-navy-100">
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="py-3 pl-5 text-ink"><span className="break-words">{r.label}</span>{r.usd > 0 && <span className="block text-ink-muted">Paid {usd(r.usd)} so far</span>}</td>
            {COLS.map(([k]) => <td key={k} className={cn('px-1 py-3 text-right align-top tabular-nums last:pr-5 sm:px-4', r[k] ? 'text-ink' : 'text-ink-subtle')}>{r[k]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** How many of the people who opened the demo became clients, and which place or ad they came from. */
export function Funnel({ list }: { list: Visitor[] }) {
  const [view, setView] = useState<'from' | 'week'>('from');
  const [place, setPlace] = useState('facebook');
  const [ad, setAd] = useState('');
  const [to, setTo] = useState<'site' | 'demo'>('site');
  const s = steps(list);
  const link = adLink(place, ad, to);
  const share = (n: number) => (s.demo ? `${Math.round((n / s.demo) * 100)}% of the demo` : '');
  return (
    <section aria-label="From visitor to client">
      <h2 className="text-base font-semibold text-ink">From visitor to client</h2>
      <p className="mb-3 text-sm text-ink-muted">Every person counts once, in the week they first showed up. The last 12 months.</p>
      <Card className="overflow-hidden">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 border-b border-navy-100 p-5 sm:grid-cols-4">
          {([['Opened the demo', s.demo, ''], ['Left a number', s.phone, ''], ['Started a trial', s.trial, share(s.trial)], ['Paid', s.paid, share(s.paid)]] as const).map(([label, n, sub]) => (
            <div key={label}><dt className="text-sm text-ink-muted">{label}</dt><dd className="mt-0.5 text-2xl font-semibold tabular-nums text-ink">{n}</dd>{sub && <dd className="text-sm text-ink-muted">{sub}</dd>}</div>
          ))}
        </dl>
        <div className="flex gap-2 px-5 pt-4" role="group" aria-label="Show by">
          {([['from', 'Where from'], ['week', 'By week']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cn('h-10 rounded-xl px-3.5 text-sm', view === v ? 'bg-navy-900 font-medium text-white' : 'border border-navy-100 bg-white text-ink hover:bg-navy-50')}>{label}</button>
          ))}
        </div>
        {view === 'from'
          ? list.length ? <Table first="Came from" rows={bySource(list)} /> : <p className="px-5 py-8 text-center text-sm text-ink-muted">Nobody yet. The next visitor of the demo shows up here.</p>
          : <Table first="Week of" rows={byWeek(list, 8).map((w) => ({ ...w, key: w.week, label: weekName(w.week) }))} />}
        <details className="border-t border-navy-100 px-5 py-4">
          <summary className="cursor-pointer text-sm font-medium text-ink">Make a link for an ad or a post</summary>
          <p className="mt-2 text-sm text-ink-muted">Put this link in the ad. Then you see here how many people it brought and how many of them paid.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <FormField label="Where" htmlFor="ad-place"><Select id="ad-place" value={place} onChange={(e) => setPlace(e.target.value)}><option value="facebook">Facebook</option><option value="instagram">Instagram</option><option value="google-ads">Google Ads</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="linkedin">LinkedIn</option><option value="email">Email</option><option value="flyer">Flyer or card</option></Select></FormField>
            <FormField label="Name of the ad" htmlFor="ad-name"><Input id="ad-name" value={ad} maxLength={40} placeholder="Payroll video" onChange={(e) => setAd(e.target.value)} /></FormField>
            <FormField label="Opens" htmlFor="ad-to"><Select id="ad-to" value={to} onChange={(e) => setTo(e.target.value as 'site' | 'demo')}><option value="site">The website</option><option value="demo">The demo</option></Select></FormField>
          </div>
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-navy-50 px-4 py-2"><span className="min-w-0 flex-1 break-all text-sm text-ink">{link}</span><CopyButton value={link} /></div>
        </details>
      </Card>
    </section>
  );
}
