import { useState } from 'react';
import { errorMessage } from '@/lib/supabase';
import { formatDateTime } from '@/lib/datetime';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useCorrections, useDecideCorrection } from '@/hooks/useCorrections';
import { useScope } from '@/hooks/useManagers';
import { Button } from '@/components/ui/Button';

/** Owner, or a manager for his people: the "I forgot to clock in/out" requests waiting for a decision. */
export function CorrectionRequestsCard() {
  const { timezone } = useCompanyContext();
  const list = useCorrections(true);
  const decide = useDecideCorrection();
  const [error, setError] = useState<string | null>(null);
  const { mine } = useScope();
  const rows = (list.data ?? []).filter((r) => mine(r.employee_id));
  if (!rows.length) return null;

  const act = (id: string, approve: boolean) => {
    setError(null);
    decide.mutate({ id, approve }, { onError: (e) => setError(errorMessage(e, 'Could not save.')) });
  };

  return (
    <section className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <h2 className="text-sm font-bold text-ink">Hours to fix · {rows.length}</h2>
      <p className="text-xs text-ink-muted">Employees say they forgot to clock in or out. Approve to add the hours, or reject.</p>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      <ul className="mt-3 space-y-2">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3">
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">
                {r.employee?.full_name ?? 'Employee'} · {r.kind === 'in' ? 'forgot to clock in' : 'forgot to clock out'}
              </p>
              <p className="text-xs text-ink-muted">
                {r.job_site?.name} · {r.requested_in ? `${formatDateTime(r.requested_in, timezone)} → ` : 'until '}{formatDateTime(r.requested_out, timezone)}
              </p>
              {r.note && <p className="text-xs text-ink-subtle">“{r.note}”</p>}
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={decide.isPending} onClick={() => act(r.id, false)}>Reject</Button>
              <Button variant="primary" disabled={decide.isPending} onClick={() => act(r.id, true)}>Approve</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
