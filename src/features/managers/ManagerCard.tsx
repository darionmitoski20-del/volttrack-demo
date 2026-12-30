import { useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import type { MemberWithProfile } from '@/hooks/types';
import { useEmployees } from '@/hooks/useEmployees';
import { canText, useManagerActions, useManagers } from '@/hooks/useManagers';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/Card';
import { Select } from '@/components/ui/form';
import { ManagerForm } from './ManagerForm';
import { useManagersAllowed } from './useManagersAllowed';

/** On a worker's page: whom he reports to, or what he can do as a manager. */
export function ManagerCard({ member }: { member: MemberWithProfile }) {
  const crew = useEmployees();
  const managers = useManagers();
  const allowed = useManagersAllowed();
  const { setManager } = useManagerActions();
  const [open, setOpen] = useState(false);
  if (!allowed || !managers.data) return null;
  const me = managers.data.find((g) => g.user_id === member.user_id);
  const name = (id: string) => crew.data?.find((m) => m.user_id === id)?.profile.full_name ?? 'Manager';
  const people = (crew.data ?? []).filter((m) => m.manager_id === member.user_id);

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-3">
        <CardTitle>{me ? 'Manager' : 'Reports to'}</CardTitle>
        <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>{me ? 'Change' : 'Make manager'}</Button>
      </CardHeader>
      <CardBody>
        {me ? (
          <div className="space-y-1 text-sm">
            <p className="text-ink">{people.length ? people.map((m) => m.profile.full_name).join(', ') : 'No people yet'}</p>
            <p className="text-ink-muted">{canText(me.perms)}</p>
          </div>
        ) : (
          <>
            <Select aria-label="Reports to" value={managers.data.some((g) => g.user_id === member.manager_id) ? member.manager_id! : ''} disabled={setManager.isPending}
              onChange={(e) => setManager.mutate({ userId: member.user_id, managerId: e.target.value || null })}>
              <option value="">You (owner)</option>
              {managers.data.map((g) => <option key={g.user_id} value={g.user_id}>{name(g.user_id)}</option>)}
            </Select>
            {setManager.isError && <p role="alert" className="mt-2 text-sm text-red-700">{errorMessage(setManager.error, 'Could not save. Try again.')}</p>}
          </>
        )}
      </CardBody>
      {open && <ManagerForm userId={member.user_id} onClose={() => setOpen(false)} />}
    </Card>
  );
}
