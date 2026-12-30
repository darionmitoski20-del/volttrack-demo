import { useState } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import type { MemberWithProfile } from '@/hooks/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { useEmployees } from '@/hooks/useEmployees';
import { canText, useManagers, type Manager } from '@/hooks/useManagers';
import { Avatar, MemberStatusBadge } from '@/components/ui/widgets';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { SkeletonRows } from '@/components/ui/states';
import { ManagerForm } from './ManagerForm';
import { useManagersAllowed } from './useManagersAllowed';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Who reports to whom: the owner on top, his managers with their people, then everybody who reports to him directly. */
export function ManagersView() {
  const { profile } = useAuth();
  const crew = useEmployees();
  const managers = useManagers();
  const allowed = useManagersAllowed();
  const [edit, setEdit] = useState<string | null>(null);
  const [choose, setChoose] = useState(false);

  if (crew.isLoading || managers.isLoading) return <Card><div className="p-4"><SkeletonRows rows={5} /></div></Card>;
  const workers = (crew.data ?? []).filter((m) => m.role === 'employee');
  const bosses = (managers.data ?? []).flatMap((g) => { const m = workers.find((w) => w.user_id === g.user_id); return m ? [{ g, m }] : []; });
  const isBoss = (id: string | null | undefined) => bosses.some((b) => b.m.user_id === id);
  const direct = workers.filter((m) => !isBoss(m.user_id) && !isBoss(m.manager_id));

  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-4 py-4">
          <Avatar name={profile?.full_name ?? 'Owner'} url={profile?.avatar_url} id={profile?.id} />
          <div className="min-w-0 flex-1 basis-44">
            <p className="font-semibold text-ink">{profile?.full_name ?? 'Owner'} <span className="font-normal text-ink-muted">(you, owner)</span></p>
            <p className="text-sm text-ink-muted">Sees everybody and everything</p>
          </div>
          {allowed && workers.some((m) => !isBoss(m.user_id)) && (
            <Button variant="primary" icon={<UserPlus className="h-4 w-4" />} className="w-full sm:w-auto" onClick={() => setChoose(true)}>Make a manager</Button>
          )}
        </div>
        {!allowed && (
          <p className="border-t border-navy-100 px-4 py-3 text-sm text-ink-muted">
            Managers run their own crew: they approve hours and plan the days, and you decide what each one can do. Managers are part of the Pro and Business plans.{' '}
            <Link to="/app/settings#billing" className="font-semibold text-ink underline underline-offset-4">See plans</Link>
          </p>
        )}
        {allowed && !bosses.length && (
          <p className="border-t border-navy-100 px-4 py-3 text-sm text-ink-muted">Managers run their own crew: they approve hours and plan the days. You pick the people and the rights, and you can take them back any time.</p>
        )}
      </Card>

      {bosses.map(({ g, m }) => <Team key={g.user_id} g={g} m={m} people={workers.filter((w) => w.manager_id === g.user_id)} onEdit={() => setEdit(g.user_id)} />)}

      {direct.length > 0 && (
        <Card>
          <p className="border-b border-navy-100 px-4 py-3 text-sm font-semibold text-ink">{bosses.length ? 'Report to you directly' : 'Your crew'} <span className="font-normal text-ink-muted">({direct.length})</span></p>
          <People list={direct} />
        </Card>
      )}

      <Modal open={choose} onClose={() => setChoose(false)} title="Who will be a manager?">
        <ul className="-mx-2">
          {workers.filter((m) => !isBoss(m.user_id) && m.status === 'active').map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => { setChoose(false); setEdit(m.user_id); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-navy-50">
                <Avatar name={m.profile.full_name} url={m.profile.avatar_url} id={m.user_id} size="sm" />
                <span className="text-sm font-medium text-ink">{m.profile.full_name}</span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>
      {edit && <ManagerForm key={edit} userId={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function Team({ g, m, people, onEdit }: { g: Manager; m: MemberWithProfile; people: MemberWithProfile[]; onEdit: () => void }) {
  return (
    <Card>
      <div className="flex items-start gap-3 px-4 py-4">
        <Avatar name={m.profile.full_name} url={m.profile.avatar_url} id={m.user_id} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
            <Link to={`/app/employees/${m.user_id}`} className="hover:underline">{m.profile.full_name}</Link>
            <Badge tone="volt">Manager</Badge>
            {m.status !== 'active' && <MemberStatusBadge status={m.status} />}
          </p>
          <p className="text-sm text-ink-muted">{count(people.length, 'person', 'people')}, {g.all_sites ? 'all job sites' : count(g.sites.length, 'job site', 'job sites')}</p>
          <p className="mt-1 text-[13px] text-ink-muted">{canText(g.perms)}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onEdit}>Change</Button>
      </div>
      {people.length > 0 && <div className="mb-4 ml-8 mr-4 border-l-2 border-volt-500 pl-1"><People list={people} /></div>}
    </Card>
  );
}

function People({ list }: { list: MemberWithProfile[] }) {
  return (
    <ul>
      {list.map((m) => (
        <li key={m.id}>
          <Link to={`/app/employees/${m.user_id}`} className="flex min-h-12 items-center gap-3 px-4 py-2 hover:bg-navy-50">
            <Avatar name={m.profile.full_name} url={m.profile.avatar_url} id={m.user_id} size="sm" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{m.profile.full_name}</span>
            {m.status !== 'active' && <MemberStatusBadge status={m.status} />}
          </Link>
        </li>
      ))}
    </ul>
  );
}
