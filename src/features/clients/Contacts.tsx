import { useState } from 'react';
import { Phone, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField, Input, Textarea } from '@/components/ui/form';
import { Modal } from '@/components/ui/Modal';
import { ago, callDay, callsToday, plusDays, STATUSES, today, type Contact, type ContactStatus, type DemoEmail } from './admin';

export type Act = (key: string, name: string, args: Record<string, unknown>, done: string) => Promise<boolean>;
export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '').replace(/^(\d{10})$/, '+1$1')}`;

/** On top of the panel: who to call today, and what was said the last time. */
export function CallsToday({ emails, contacts, open }: { emails: DemoEmail[]; contacts: Contact[]; open: (email: string) => void }) {
  const calls = callsToday(emails, contacts);
  const next = contacts.filter((c) => c.next_call && c.next_call > today()).sort((a, b) => a.next_call!.localeCompare(b.next_call!))[0];
  return (
    <section aria-label="To call today">
      <h2 className="mb-2 text-base font-semibold text-ink">To call today {calls.length > 0 && <span className="font-normal text-ink-muted">({calls.length})</span>}</h2>
      <Card className="divide-y divide-navy-100">
        {calls.length === 0 && (
          <p className="px-5 py-5 text-sm text-ink-muted">Nobody today.{next ? ` The next one is ${next.company || next.name || next.email}, ${callDay(next.next_call!)}.` : ' Open a person below and pick a day, and they show up here.'}</p>
        )}
        {calls.map((c) => (
          <div key={c.email} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
            <button type="button" onClick={() => open(c.email)} className="min-w-0 flex-1 basis-56 text-left">
              <p className="break-words font-medium text-ink underline-offset-4 hover:underline">{c.name || c.phone || c.email}</p>
              {c.name || c.phone ? <p className="break-all text-sm text-ink-muted">{[c.name && c.phone, c.email].filter(Boolean).join(', ')}</p> : null}
              <p className={cn('text-sm', c.late ? 'font-medium text-red-700' : 'text-ink-muted')}>{c.why}</p>
              {c.note && <p className="mt-1 line-clamp-2 text-sm text-ink">{c.note}</p>}
            </button>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => open(c.email)}>Write a note</Button>
              {c.phone && <a href={telLink(c.phone)} className="inline-flex h-11 items-center gap-2 rounded-xl bg-volt-500 px-4 text-sm font-semibold text-navy-900 hover:bg-volt-400"><Phone className="h-4 w-4" aria-hidden />Call</a>}
            </div>
          </div>
        ))}
      </Card>
    </section>
  );
}

/** How it stands, when to call next and what was said. For a demo visitor, a request or a client: the same person has the same notes. */
export function ContactForm({ email, contact, act, busy, onSaved }: { email: string; contact?: Contact; act: Act; busy: string | null; onSaved?: () => void }) {
  const [status, setStatus] = useState<ContactStatus>(contact?.status ?? 'new');
  const [next, setNext] = useState(contact?.next_call ?? '');
  const [note, setNote] = useState('');
  const now = today();
  const no = status === 'not_interested';
  const changed = status !== (contact?.status ?? 'new') || next !== (contact?.next_call ?? '') || !!note.trim();
  const pick = (s: ContactStatus) => {
    setStatus(s);
    if (s === 'not_interested') setNext('');
    else if (s === 'call_again' && !next) setNext(plusDays(now, 1));
  };
  const save = async () => {
    if (await act(`crm-${email}`, 'admin_contact_save', { p_email: email, p_status: status, p_next: next || null, p_note: note }, next && !no ? `Next call: ${callDay(next)}` : 'No call planned')) { setNote(''); onSaved?.(); }
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink">How it stands</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="How it stands">
          {STATUSES.map((s) => (
            <button key={s.id} type="button" aria-pressed={status === s.id} onClick={() => pick(s.id)}
              className={cn('h-11 rounded-xl px-2 text-sm', status === s.id ? 'bg-navy-900 font-medium text-white' : 'border border-navy-100 bg-white text-ink hover:bg-navy-50')}>{s.label}</button>
          ))}
        </div>
      </div>
      {!no && (
        <div>
          <FormField label="Next call" htmlFor={`next-${email}`}>
            <Input id={`next-${email}`} type="date" min={now} value={next} onChange={(e) => setNext(e.target.value)} />
          </FormField>
          <div className="mt-2 flex flex-wrap gap-2">
            {([['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7]] as const).map(([label, n]) => (
              <button key={n} type="button" onClick={() => setNext(plusDays(now, n))} className={cn('h-10 rounded-xl border px-3 text-sm', next === plusDays(now, n) ? 'border-navy-900 font-medium text-ink' : 'border-navy-100 text-ink hover:bg-navy-50')}>{label}</button>
            ))}
            {next && <button type="button" onClick={() => setNext('')} className="h-10 px-2 text-sm text-ink-muted underline underline-offset-4">No more calls</button>}
          </div>
          {!!next && next <= now && <p className="mt-1 text-sm text-ink-muted">Stays on today's list until you pick another day.</p>}
        </div>
      )}
      <FormField label="What did they say?" htmlFor={`note-${email}`}>
        <Textarea id={`note-${email}`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="12 people, uses paper timesheets, wants to show his partner" />
      </FormField>
      <Button variant="primary" fullWidth disabled={!changed} loading={busy === `crm-${email}`} onClick={() => void save()}>Save</Button>

      {!!contact?.notes.length && (
        <ul className="divide-y divide-navy-100 border-t border-navy-100">
          {contact.notes.map((n) => (
            <li key={n.id} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1"><p className="whitespace-pre-wrap break-words text-sm text-ink">{n.body}</p><p className="mt-0.5 text-sm text-ink-muted">{ago(n.at)}</p></div>
              <button type="button" aria-label="Delete this note" disabled={busy === n.id} onClick={() => void act(n.id, 'admin_note_delete', { p_id: n.id }, 'Note deleted')} className="rounded-lg p-2 text-ink-subtle hover:bg-navy-50 hover:text-red-700"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Opened from the list of calls or from a request: the person, his number and the form. */
export function ContactModal({ email, title, phone, contact, act, busy, onClose }: { email: string; title: string; phone: string | null; contact?: Contact; act: Act; busy: string | null; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title={title}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {phone && <a href={telLink(phone)} className="inline-flex h-11 items-center gap-2 rounded-xl bg-volt-500 px-4 text-sm font-semibold text-navy-900 hover:bg-volt-400"><Phone className="h-4 w-4" aria-hidden />{phone}</a>}
        <a href={`mailto:${email}`} className="inline-flex min-h-11 items-center break-all rounded-xl border border-navy-100 px-4 py-2 text-sm text-ink hover:bg-navy-50">{email}</a>
      </div>
      <ContactForm email={email} contact={contact} act={act} busy={busy} onSaved={onClose} />
    </Modal>
  );
}

export function ContactBadge({ contact }: { contact?: Contact }) {
  if (!contact || contact.status === 'new') return null;
  const s = STATUSES.find((x) => x.id === contact.status)!;
  return <Badge tone={s.tone}>{s.label}{contact.next_call ? `: ${callDay(contact.next_call)}` : ''}</Badge>;
}
