import { useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/supabase';
import { useEmployees } from '@/hooks/useEmployees';
import { useJobSiteOptions } from '@/hooks/useJobSites';
import { PERMS, PRESETS, presetOf, useManagerActions, useManagers, type Perm } from '@/hooks/useManagers';
import { Avatar } from '@/components/ui/widgets';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { Switch } from '@/features/clients/Switch';

/** The owner's form: what this manager may do, his people, his job sites. The same form appoints him and changes him later. */
export function ManagerForm({ userId, onClose }: { userId: string; onClose: () => void }) {
  const crew = useEmployees();
  const managers = useManagers();
  const sites = useJobSiteOptions();
  const { save, remove } = useManagerActions();
  const { showToast } = useToast();
  const now = managers.data?.find((g) => g.user_id === userId) ?? null;
  const person = crew.data?.find((m) => m.user_id === userId);
  const name = person?.profile.full_name ?? 'Worker';
  const first = name.split(' ')[0];

  const [perms, setPerms] = useState<Perm[]>(now?.perms ?? PRESETS[1]!.perms);
  const [people, setPeople] = useState<string[]>(() => (crew.data ?? []).filter((m) => now && m.manager_id === userId).map((m) => m.user_id));
  const [allSites, setAllSites] = useState(now?.all_sites ?? true);
  const [picked, setPicked] = useState<string[]>(now?.sites ?? []);
  const [error, setError] = useState<string | null>(null);
  const [askRemove, setAskRemove] = useState(false);

  const bosses = new Map((managers.data ?? []).map((g) => [g.user_id, crew.data?.find((m) => m.user_id === g.user_id)?.profile.full_name ?? 'another manager']));
  // managers answer to the owner, so they are not on anybody's list
  const workers = (crew.data ?? []).filter((m) => m.role === 'employee' && m.user_id !== userId && !bosses.has(m.user_id));
  const openSites = (sites.data ?? []).filter((s) => (s.status !== 'archived' && s.status !== 'completed') || picked.includes(s.id));
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const preset = presetOf(perms);

  const submit = async () => {
    setError(null);
    if (!allSites && !picked.length && perms.includes('schedule')) { setError('Pick at least one job site, or switch on all job sites.'); return; }
    try {
      await save.mutateAsync({ userId, perms, allSites, sites: picked, people });
      showToast(now ? 'Saved' : `${name} is a manager now`, now ? `Works for ${first} right away` : `${first} got a message`);
      onClose();
    } catch (e) { setError(errorMessage(e, 'Could not save. Try again.')); }
  };

  return (
    <>
      <Modal open={!askRemove} onClose={onClose} title={now ? `${name}, manager` : `Make ${name} a manager`}>
        <div className="space-y-6">
          <section>
            <h3 className="text-sm font-semibold text-ink">What {first} can do</h3>
            <div className="mt-2 flex gap-1 rounded-xl bg-navy-50 p-1" role="group" aria-label="Quick choice">
              {PRESETS.map((p) => (
                <button key={p.name} type="button" aria-pressed={preset === p.name} onClick={() => setPerms(p.perms)}
                  className={cn('min-h-10 flex-1 rounded-lg text-sm font-semibold', preset === p.name ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink')}>{p.name}</button>
              ))}
              {!preset && <span className="grid min-h-10 flex-1 place-items-center rounded-lg bg-white text-sm font-semibold text-ink shadow-sm">Your choice</span>}
            </div>
            <ul className="mt-2 divide-y divide-navy-100">
              {PERMS.map((p) => (
                <li key={p.key} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink">{p.label}</p>
                    <p className="text-xs text-ink-muted">{p.about}</p>
                  </div>
                  <Switch on={perms.includes(p.key)} label={p.label} onChange={() => setPerms(flip(perms, p.key))} />
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="text-sm font-semibold text-ink">{first}&apos;s people ({people.length})</h3>
            <p className="text-xs text-ink-muted">Everybody else reports to you.</p>
            <ul className="mt-2 overflow-hidden rounded-xl border border-navy-100">
              {workers.map((m) => (
                <Pick key={m.user_id} on={people.includes(m.user_id)} onClick={() => setPeople(flip(people, m.user_id))} title={m.profile.full_name}
                  sub={m.manager_id && m.manager_id !== userId ? `Now with ${bosses.get(m.manager_id) ?? 'another manager'}` : undefined}
                  icon={<Avatar name={m.profile.full_name} url={m.profile.avatar_url} id={m.user_id} size="sm" />} />
              ))}
              {!workers.length && <li className="px-3 py-3 text-sm text-ink-muted">Nobody else is on your crew yet.</li>}
            </ul>
          </section>

          <section>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">All job sites</h3>
                <p className="text-xs text-ink-muted">New ones too. Switch off to pick them.</p>
              </div>
              <Switch on={allSites} label="All job sites" onChange={() => setAllSites(!allSites)} />
            </div>
            {!allSites && (
              <ul className="mt-2 overflow-hidden rounded-xl border border-navy-100">
                {openSites.map((s) => <Pick key={s.id} on={picked.includes(s.id)} onClick={() => setPicked(flip(picked, s.id))} title={s.name} />)}
              </ul>
            )}
          </section>

          <section className="rounded-xl bg-navy-50 px-4 py-3 text-[13px] leading-relaxed text-ink-muted">
            <p><b className="font-semibold text-ink">Always only you:</b> subscription, company settings, hourly rates, managers, and deleting people or the company.</p>
            <p className="mt-1.5">{first}&apos;s own hours come to you. You see everything and can change any decision.</p>
          </section>

          {now && (
            <button type="button" onClick={() => setAskRemove(true)} className="min-h-11 text-sm font-medium text-red-700 underline underline-offset-4">Remove as manager</button>
          )}

          <div className="sticky -mx-5 border-t border-navy-100 bg-white px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]" style={{ bottom: 'calc(-1 * max(1.25rem, env(safe-area-inset-bottom)))', marginBottom: 'calc(-1 * max(1.25rem, env(safe-area-inset-bottom)))' }}>
            {error && <p role="alert" className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <Button variant="primary" size="lg" fullWidth loading={save.isPending} onClick={submit}>{now ? 'Save changes' : 'Make manager'}</Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={askRemove}
        title={`Remove ${name} as manager?`}
        message={
          <div className="space-y-3">
            <p>{first} becomes a normal worker again{people.length ? ' and the crew reports to you' : ''}. All hours and history stay.</p>
            {remove.isError && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-red-700">{errorMessage(remove.error, 'Could not remove. Try again.')}</p>}
          </div>
        }
        confirmLabel="Remove as manager"
        loading={remove.isPending}
        onCancel={() => { remove.reset(); setAskRemove(false); }}
        onConfirm={() => remove.mutate(userId, { onSuccess: () => { showToast(`${name} is not a manager anymore`, 'Their people report to you.'); onClose(); } })}
      />
    </>
  );
}

function Pick({ on, onClick, title, sub, icon }: { on: boolean; onClick: () => void; title: string; sub?: string; icon?: React.ReactNode }) {
  return (
    <li className="border-b border-navy-100 last:border-0">
      <button type="button" role="checkbox" aria-checked={on} onClick={onClick} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-navy-50">
        <span className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-md border', on ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-300 bg-white')}>{on && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />}</span>
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{title}</span>
          {sub && <span className="block truncate text-xs text-ink-muted">{sub}</span>}
        </span>
      </button>
    </li>
  );
}
