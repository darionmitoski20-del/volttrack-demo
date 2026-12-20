import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { errorMessage } from '@/lib/supabase';
import { localInputToUtcIso, toLocalInputValue } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useCreateBid, useParseInvite, useUpdateBid, type BidInput, type BidRow } from '@/hooks/useBids';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormField, Input, Textarea } from '@/components/ui/form';

interface Form {
  name: string;
  address: string;
  gc_name: string;
  gc_contact: string;
  scope: string;
  due: string;
  walk: string;
  amount: string;
  notes: string;
}

/** "Fill from email" (AI) is hidden for now; set to true to show it again. */
const SHOW_EMAIL_FILL = false;

const EMPTY: Form = { name: '', address: '', gc_name: '', gc_contact: '', scope: '', due: '', walk: '', amount: '', notes: '' };

/** Add a bid (by hand or from a pasted invitation email) or edit one. */
export function BidFormModal({
  open,
  bid,
  onClose,
  onSaved,
}: {
  open: boolean;
  bid?: BidRow | null;
  onClose: () => void;
  onSaved?: (siteId: string) => void;
}) {
  const { timezone } = useCompanyContext();
  const create = useCreateBid();
  const update = useUpdateBid();
  const parse = useParseInvite();
  const [f, setF] = useState<Form>(EMPTY);
  const [email, setEmail] = useState('');
  const [fromEmail, setFromEmail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setFilled(false);
    setEmail('');
    setFromEmail(false);
    setF(
      bid
        ? {
            name: bid.site.name,
            address: bid.site.address ?? '',
            gc_name: bid.gc_name ?? '',
            gc_contact: bid.gc_contact ?? '',
            scope: bid.scope ?? '',
            due: bid.due_at ? toLocalInputValue(bid.due_at, timezone) : '',
            walk: bid.walkthrough_at ? toLocalInputValue(bid.walkthrough_at, timezone) : '',
            amount: bid.amount != null ? String(bid.amount) : '',
            notes: bid.notes ?? '',
          }
        : EMPTY,
    );
  }, [open, bid, timezone]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  const readEmail = () => {
    setError(null);
    parse.mutate(email, {
      onSuccess: (r) => {
        const when = (v?: string | null) => {
          if (!v) return '';
          const d = new Date(v);
          return Number.isNaN(d.getTime()) ? '' : toLocalInputValue(d, timezone);
        };
        setF((p) => ({
          ...p,
          name: r.name || p.name,
          address: r.address || p.address,
          gc_name: r.gc_name || p.gc_name,
          gc_contact: r.gc_contact || p.gc_contact,
          scope: r.scope || p.scope,
          due: when(r.due_at) || p.due,
          walk: when(r.walkthrough_at) || p.walk,
        }));
        setFromEmail(true);
        setFilled(true);
      },
      onError: (e) => setError(errorMessage(e, 'Could not read the email.')),
    });
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!f.name.trim()) return setError('Enter the project name.');
    const amount = f.amount.trim() ? Number(f.amount.replace(/[$,\s]/g, '')) : null;
    if (amount != null && (Number.isNaN(amount) || amount < 0)) return setError('Bid amount must be a number.');
    const input: BidInput = {
      name: f.name.trim(),
      address: f.address.trim() || null,
      gc_name: f.gc_name.trim() || null,
      gc_contact: f.gc_contact.trim() || null,
      scope: f.scope.trim() || null,
      due_at: f.due ? localInputToUtcIso(f.due, timezone) : null,
      walkthrough_at: f.walk ? localInputToUtcIso(f.walk, timezone) : null,
      amount,
      notes: f.notes.trim() || null,
      source: fromEmail ? 'email' : 'manual',
    };
    if (bid) {
      update.mutate({ bid, input }, { onSuccess: () => { onSaved?.(bid.job_site_id); onClose(); }, onError: (er) => setError(errorMessage(er, 'Could not save.')) });
    } else {
      create.mutate(input, { onSuccess: (id) => { onSaved?.(id); onClose(); }, onError: (er) => setError(errorMessage(er, 'Could not save.')) });
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={bid ? 'Edit bid' : 'New bid'} className="max-w-2xl">
      <form onSubmit={save} className="space-y-4" noValidate>
        {SHOW_EMAIL_FILL && !bid && (
          <div className="rounded-2xl border border-volt-400 bg-volt-400/10 p-4">
            <p className="text-sm font-semibold text-ink">Got the invitation by email?</p>
            <p className="mb-2 text-xs text-ink-muted">Copy the whole email and paste it here. AI fills in the fields below.</p>
            <Textarea
              rows={4}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Paste the invitation to bid email…"
              aria-label="Invitation email"
            />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" variant="primary" icon={<Sparkles className="h-4 w-4" />} loading={parse.isPending} disabled={email.trim().length < 20} onClick={readEmail}>
                Fill from email
              </Button>
              {filled && <span className="text-xs font-medium text-emerald-700">Filled in. Check the fields below.</span>}
            </div>
          </div>
        )}

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <FormField label="Project name" htmlFor="b-name" required>
          <Input id="b-name" value={f.name} onChange={set('name')} placeholder="e.g. Riverside Elementary – Addition" />
        </FormField>
        <FormField label="Project address" htmlFor="b-addr">
          <Input id="b-addr" value={f.address} onChange={set('address')} />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="GC / Client" htmlFor="b-gc">
            <Input id="b-gc" value={f.gc_name} onChange={set('gc_name')} />
          </FormField>
          <FormField label="GC contact (name, email, phone)" htmlFor="b-gcc">
            <Input id="b-gcc" value={f.gc_contact} onChange={set('gc_contact')} />
          </FormField>
          <FormField label="Bid due" htmlFor="b-due">
            <Input id="b-due" type="datetime-local" value={f.due} onChange={set('due')} />
          </FormField>
          <FormField label="Walk-through" htmlFor="b-walk">
            <Input id="b-walk" type="datetime-local" value={f.walk} onChange={set('walk')} />
          </FormField>
          <FormField label="Scope" htmlFor="b-scope">
            <Input id="b-scope" value={f.scope} onChange={set('scope')} placeholder="e.g. Electrical + low voltage" />
          </FormField>
          <FormField label="Bid amount ($)" htmlFor="b-amt">
            <Input id="b-amt" inputMode="decimal" value={f.amount} onChange={set('amount')} placeholder="Fill in when you send it" />
          </FormField>
        </div>
        <FormField label="Notes" htmlFor="b-notes">
          <Textarea id="b-notes" rows={3} value={f.notes} onChange={set('notes')} />
        </FormField>
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={create.isPending || update.isPending}>
            {bid ? 'Save' : 'Add bid'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
