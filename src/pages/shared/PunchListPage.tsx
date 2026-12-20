import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, ClipboardList, FileText, MapPin, Plus, RotateCcw, Sparkles, Trash2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { formatDate, localDateKey } from '@/lib/datetime';

/** A date-only value (YYYY-MM-DD) shown as that same day everywhere. */
const day = (key: string) => formatDate(`${key}T12:00:00Z`, 'UTC');
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useJobSite } from '@/hooks/useJobSites';
import { useCurrentPlan, usePlanIssues, useSetIssueStatus, useDeleteIssue, type PlanIssueRow } from '@/hooks/usePlans';
import { punchFileUrl, useAddPunchItems, useAddPunchList, useDeletePunchList, useParsePunch, usePunchLists } from '@/hooks/usePunch';
import { placePunch, queueKey, type PlacedPunch } from '@/features/punch/place';
import type { PunchList } from '@/lib/database.types';
import { Card, CardBody } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal, ConfirmDialog } from '@/components/ui/Modal';
import { FormField, Input, Textarea } from '@/components/ui/form';
import { EmptyState, SkeletonRows } from '@/components/ui/states';

/** Punch lists of a job site. The owner uploads the email/PDF and marks the items on the plan; the crew fixes them. */
export function PunchListPage() {
  const { id = '' } = useParams();
  const { role, timezone } = useCompanyContext();
  const isOwner = role === 'owner';
  const base = isOwner ? `/app/job-sites/${id}` : `/me/job-sites/${id}`;
  const site = useJobSite(id);
  const lists = usePunchLists(id);
  const issues = usePlanIssues(id);
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const navigate = useNavigate();

  const byList = useMemo(() => {
    const m = new Map<string, PlanIssueRow[]>();
    for (const i of issues.data ?? []) if (i.punch_list_id) m.set(i.punch_list_id, [...(m.get(i.punch_list_id) ?? []), i]);
    return m;
  }, [issues.data]);

  const all = lists.data ?? [];
  const isDone = (p: PunchList) => { const it = byList.get(p.id) ?? []; return it.length > 0 && it.every((i) => i.status === 'fixed'); };
  const shown = showDone ? all : all.filter((p) => !isDone(p));
  const doneCount = all.filter(isDone).length;

  return (
    <div className="space-y-5">
      <Link to={isOwner ? base : '/me/job-sites'} className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {site.data?.name ?? 'Job site'}
      </Link>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-ink sm:text-2xl">Punch list</h1>
          <p className="text-sm text-ink-muted">
            {isOwner ? 'Upload the punch list you got by email, then mark each item on the plan.' : 'Items to fix on this job. Open one on the plan and tap Fixed when it is done.'}
          </p>
        </div>
        {isOwner && (
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add punch list</Button>
        )}
      </div>

      {lists.isLoading || issues.isLoading ? (
        <Card><CardBody><SkeletonRows rows={4} /></CardBody></Card>
      ) : all.length === 0 ? (
        <Card>
          <EmptyState
            icon={ClipboardList}
            title="No punch list yet"
            description={isOwner ? 'When the GC, architect or inspector sends a punch list, add it here with the email or PDF.' : 'When the owner adds a punch list it shows up here.'}
            action={isOwner && <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add punch list</Button>}
          />
        </Card>
      ) : (
        <>
          {shown.length === 0 && (
            <Card><CardBody><p className="flex items-center gap-2 text-sm font-semibold text-emerald-700"><Check className="h-4 w-4" /> All punch lists on this job are done.</p></CardBody></Card>
          )}
          {shown.map((p) => (
            <PunchCard key={p.id} list={p} items={byList.get(p.id) ?? []} base={base} isOwner={isOwner} timezone={timezone} />
          ))}
          {doneCount > 0 && (
            <button type="button" className="text-sm font-semibold text-ink-muted underline" onClick={() => setShowDone((v) => !v)}>
              {showDone ? 'Hide finished lists' : `Show finished lists (${doneCount})`}
            </button>
          )}
        </>
      )}

      {isOwner && <AddPunchModal open={adding} jobSiteId={id} timezone={timezone} onClose={() => setAdding(false)} onSaved={(pid) => navigate(`${base}/plans?punch=${pid}`)} />}
    </div>
  );
}

function PunchCard({ list, items, base, isOwner, timezone }: { list: PunchList; items: PlanIssueRow[]; base: string; isOwner: boolean; timezone: string }) {
  const setStatus = useSetIssueStatus();
  const delIssue = useDeleteIssue();
  const delList = useDeletePunchList();
  const [confirm, setConfirm] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixed = items.filter((i) => i.status === 'fixed').length;
  const pct = items.length ? Math.round((fixed / items.length) * 100) : 0;
  const open = [...items].sort((a, b) => (a.status === b.status ? 0 : a.status === 'fixed' ? 1 : -1));
  const overdue = list.due_on && list.due_on < localDateKey(new Date(), timezone) && fixed < items.length;

  const openFile = async () => {
    if (!list.file_path) return;
    const w = window.open('', '_blank');
    try {
      const url = await punchFileUrl(list.file_path);
      if (w) w.location.href = url; else window.location.href = url;
    } catch (e) {
      w?.close();
      setError(errorMessage(e, 'Could not open the file.'));
    }
  };

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">{list.title}</h2>
            <p className="text-sm text-ink-muted">
              {[list.from_name && `From ${list.from_name}`, list.received_on && `received ${day(list.received_on)}`].filter(Boolean).join(' · ') || 'Punch list'}
            </p>
            {list.due_on && (
              <p className={cn('mt-1 text-sm font-semibold', overdue ? 'text-red-700' : 'text-ink')}>
                Due {day(list.due_on)}{overdue && ' · late'}
              </p>
            )}
            {list.notes && <p className="mt-1 whitespace-pre-line text-sm text-ink">{list.notes}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {list.file_path && (
              <Button size="sm" variant="secondary" icon={<FileText className="h-4 w-4" />} onClick={openFile}>
                {list.file_name && list.file_name.length < 28 ? list.file_name : 'Open email / PDF'}
              </Button>
            )}
            {isOwner && (
              <Button size="sm" variant="primary" icon={<Sparkles className="h-4 w-4" />} onClick={() => setReading(true)}>Read with AI</Button>
            )}
            {isOwner && (
              <Link
                to={`${base}/plans?punch=${list.id}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-volt-500 px-3 text-sm font-semibold text-navy-900 hover:bg-volt-400"
              >
                <MapPin className="h-4 w-4" /> Mark items on plan
              </Link>
            )}
          </div>
        </div>

        <div>
          <div className="mb-1 flex justify-between text-xs font-semibold text-ink-muted">
            <span>{fixed} of {items.length} fixed</span>
            <span>{pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-navy-100">
            <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-navy-200 px-4 py-5 text-center text-sm text-ink-muted">
            {isOwner ? 'No items yet. Tap “Mark items on plan” and tap the plan where each item is.' : 'The owner has not marked the items on the plan yet. Open the email / PDF to see the list.'}
          </p>
        ) : (
          <ul className="divide-y divide-navy-100 rounded-xl border border-navy-100">
            {open.map((i, n) => (
              <li key={i.id} className={cn('flex flex-col gap-2 p-3 sm:flex-row sm:items-center', i.status === 'fixed' && 'bg-navy-50/50')}>
                <div className="flex min-w-0 flex-1 gap-3">
                  <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold', i.status === 'fixed' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700')}>
                    {i.status === 'fixed' ? <Check className="h-3.5 w-3.5" /> : n + 1}
                  </span>
                  <div className="min-w-0">
                    <p className={cn('text-sm text-ink', i.status === 'fixed' && 'text-ink-muted line-through')}>{i.note || 'Punch item'}</p>
                    <p className="text-xs text-ink-muted">
                      Sheet {i.sheet}
                      {i.status === 'fixed' && ` · fixed${i.fixer ? ` by ${i.fixer.full_name}` : ''}${i.fixed_at ? ` ${formatDate(i.fixed_at, timezone)}` : ''}`}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 pl-9 sm:pl-0">
                  <Link to={`${base}/plans?issue=${i.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-navy-200 px-3 text-sm font-semibold hover:bg-navy-50">
                    <MapPin className="h-4 w-4" /> On plan
                  </Link>
                  {i.status === 'fixed' ? (
                    <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={() => setStatus.mutate({ id: i.id, fixed: false })}>Open again</Button>
                  ) : (
                    <Button size="sm" variant="success" icon={<Check className="h-4 w-4" />} onClick={() => setStatus.mutate({ id: i.id, fixed: true })}>Fixed</Button>
                  )}
                  {isOwner && (
                    <Button size="sm" variant="ghost" aria-label="Delete item" icon={<Trash2 className="h-4 w-4 text-red-600" />} onClick={() => delIssue.mutate(i.id)} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {isOwner && (
          <div className="flex justify-end">
            <Button size="sm" variant="ghost" className="text-red-600" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirm(true)}>Delete list</Button>
          </div>
        )}
      </CardBody>
      {isOwner && reading && <AiPunchModal list={list} base={base} existing={items.length} onClose={() => setReading(false)} />}
      <ConfirmDialog
        open={confirm}
        title="Delete punch list?"
        message="The list, its file and all its items on the plan are deleted."
        confirmLabel="Delete"
        loading={delList.isPending}
        onCancel={() => setConfirm(false)}
        onConfirm={() => delList.mutate(list, { onSuccess: () => setConfirm(false), onError: (e) => { setConfirm(false); setError(errorMessage(e, 'Could not delete.')); } })}
      />
    </Card>
  );
}

function AddPunchModal({ open, jobSiteId, timezone, onClose, onSaved }: { open: boolean; jobSiteId: string; timezone: string; onClose: () => void; onSaved: (id: string) => void }) {
  const add = useAddPunchList(jobSiteId);
  const today = localDateKey(new Date(), timezone);
  const [title, setTitle] = useState('');
  const [from, setFrom] = useState('');
  const [received, setReceived] = useState(today);
  const [due, setDue] = useState('');
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => { setTitle(''); setFrom(''); setReceived(today); setDue(''); setNotes(''); setFile(null); setError(null); };
  const close = () => { reset(); onClose(); };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError('Give the punch list a name, e.g. “GC punch walk 12/1”.');
    if (file && file.size > 25 * 1024 * 1024) return setError('The file is bigger than 25 MB.');
    add.mutate(
      { title: title.trim(), from_name: from.trim() || null, received_on: received || null, due_on: due || null, notes: notes.trim() || null, file },
      { onSuccess: (pid) => { close(); onSaved(pid); }, onError: (er) => setError(errorMessage(er, 'Could not save.')) },
    );
  };

  return (
    <Modal open={open} onClose={close} title="Add punch list" className="max-w-lg">
      <form onSubmit={save} className="space-y-4" noValidate>
        <FormField label="Name" htmlFor="pl-title" required>
          <Input id="pl-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. GC punch walk 12/1" />
        </FormField>
        <FormField label="From (GC, architect, inspector)" htmlFor="pl-from">
          <Input id="pl-from" value={from} onChange={(e) => setFrom(e.target.value)} />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Received" htmlFor="pl-rec">
            <Input id="pl-rec" type="date" value={received} onChange={(e) => setReceived(e.target.value)} />
          </FormField>
          <FormField label="Due" htmlFor="pl-due">
            <Input id="pl-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </FormField>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-ink">The email or PDF</p>
          <label htmlFor="pl-file" className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-navy-200 px-4 py-4 hover:bg-navy-50">
            <Upload className="h-5 w-5 shrink-0 text-ink-muted" />
            <span className="min-w-0 truncate text-sm text-ink">{file ? file.name : 'Choose the PDF, a screenshot or the saved email'}</span>
          </label>
          <input id="pl-file" type="file" className="sr-only" accept=".pdf,image/*,.eml,.msg,.doc,.docx,.xls,.xlsx,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <p className="mt-1 text-xs text-ink-muted">The crew can open it from the punch list.</p>
        </div>
        <FormField label="Notes" htmlFor="pl-notes">
          <Textarea id="pl-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" loading={add.isPending}>Save and mark on plan</Button>
        </div>
      </form>
    </Modal>
  );
}

const FIT = {
  device: { dot: 'bg-emerald-500', label: 'On the device' },
  room: { dot: 'bg-amber-400', label: 'In the room' },
  none: { dot: 'bg-slate-300', label: 'You place it' },
} as const;

/** AI reads the punch list and puts every item on the plan; the owner checks it and saves. */
function AiPunchModal({ list, base, existing, onClose }: { list: PunchList; base: string; existing: number; onClose: () => void }) {
  const navigate = useNavigate();
  const plan = useCurrentPlan(list.job_site_id);
  const parse = useParsePunch();
  const save = useAddPunchItems(list.job_site_id);
  const [text, setText] = useState('');
  const [rows, setRows] = useState<(PlacedPunch & { on: boolean })[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = () => {
    setError(null);
    parse.mutate(
      { punchId: list.id, text: text.trim() || undefined },
      {
        onSuccess: (ai) => {
          if (!ai.length) return setError('AI found no electrical items in this punch list.');
          const placed = placePunch(ai, plan.data?.sheets ?? [], plan.data?.items ?? []);
          setRows(placed.map((p) => ({ ...p, on: true })));
        },
        onError: (e) => setError(errorMessage(e, 'AI could not read it.')),
      },
    );
  };

  const keep = (rows ?? []).filter((r) => r.on && r.text.trim());
  const placed = keep.filter((r) => r.fit !== 'none' && r.sheet);
  const later = keep.filter((r) => r.fit === 'none' || !r.sheet);

  const confirm = () => {
    setError(null);
    save.mutate(
      { punchId: list.id, items: placed.map((r) => ({ sheet: r.sheet!, x: r.x, y: r.y, note: r.text.trim() })) },
      {
        onSuccess: () => {
          if (later.length) {
            try { sessionStorage.setItem(queueKey(list.id), JSON.stringify(later.map((r) => r.text.trim()))); } catch { /* ignore */ }
            navigate(`${base}/plans?punch=${list.id}`);
          } else onClose();
        },
        onError: (e) => setError(errorMessage(e, 'Could not save.')),
      },
    );
  };

  return (
    <Modal open onClose={onClose} title={`Read with AI · ${list.title}`} className="max-w-2xl">
      {!rows ? (
        <div className="space-y-4">
          <p className="text-sm text-ink">
            {list.file_path
              ? <>AI reads <b>{list.file_name ?? 'the file'}</b>, finds the electrical items and puts each one on the plan by its room and device.</>
              : 'This list has no file. Paste the punch list from the email below.'}
          </p>
          <FormField label={list.file_path ? 'Or paste the email text instead (optional)' : 'Punch list text'} htmlFor="ai-text">
            <Textarea id="ai-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="1. Rm 214 – cover plate missing at receptacle…" />
          </FormField>
          {!plan.isLoading && !plan.data && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">This job site has no plan in Plan Reader yet, so items can not be placed by room. You will place them by hand.</p>
          )}
          {existing > 0 && <p className="text-xs text-ink-muted">This list already has {existing} items. The new ones are added to them.</p>}
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={<Sparkles className="h-4 w-4" />} loading={parse.isPending || plan.isLoading} disabled={!list.file_path && text.trim().length < 10} onClick={read}>
              {parse.isPending ? 'Reading… (up to a minute)' : 'Read'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            {(Object.keys(FIT) as (keyof typeof FIT)[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5"><span className={cn('h-2.5 w-2.5 rounded-full', FIT[k].dot)} />{FIT[k].label} · {rows.filter((r) => r.fit === k).length}</span>
            ))}
          </div>
          <ul className="max-h-[50vh] divide-y divide-navy-100 overflow-auto rounded-xl border border-navy-100">
            {rows.map((r, n) => (
              <li key={r.key} className={cn('flex gap-3 p-3', !r.on && 'opacity-50')}>
                <input
                  type="checkbox"
                  aria-label={`Keep item ${n + 1}`}
                  className="mt-2.5 h-4 w-4 shrink-0"
                  checked={r.on}
                  onChange={(e) => setRows((rs) => rs!.map((x) => (x.key === r.key ? { ...x, on: e.target.checked } : x)))}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <Input
                    aria-label={`Item ${n + 1}`}
                    value={r.text}
                    onChange={(e) => setRows((rs) => rs!.map((x) => (x.key === r.key ? { ...x, text: e.target.value } : x)))}
                  />
                  <p className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', FIT[r.fit].dot)} />
                    <span className="truncate">{r.where}</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink">
            <b>{placed.length}</b> go on the plan now.
            {later.length > 0 && <> <b>{later.length}</b> AI could not place: after saving, the plan opens and asks you for them one by one.</>}
          </p>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRows(null)}>Back</Button>
            <Button variant="primary" loading={save.isPending} disabled={!keep.length} onClick={confirm}>Save {keep.length} items</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
