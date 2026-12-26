import { Check, Minus } from 'lucide-react';
import { useLastReminder } from '@/hooks/useTimesheets';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { formatDateTime } from '@/lib/datetime';

function Mark({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-navy-50 text-ink-subtle'}`}>
      {ok ? <Check className="h-3 w-3" /> : <Minus className="h-3 w-3" />}{label}<span className="sr-only">{ok ? ' yes' : ' no'}</span>
    </span>
  );
}

/** Shows the owner that the last reminder arrived, and who has submitted since. */
export function LastReminder() {
  const { timezone, userId } = useCompanyContext();
  const isDemo = !!useAuth().session?.user.is_anonymous;
  const rows = useLastReminder().data ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="mt-4 rounded-xl border border-navy-100">
      <p className="border-b border-navy-100 px-3 py-2 text-xs font-semibold text-ink-muted">Last reminder · {formatDateTime(rows[0]!.sent_at, timezone)}</p>
      <ul className="max-h-72 divide-y divide-navy-50 overflow-y-auto">
        {rows.map((r) => (
          <li key={r.user_id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2.5">
            <span className="text-sm font-medium text-ink">{r.user_id === userId ? 'You, as Employee' : r.full_name || 'Crew member'}</span>
            <span className="flex flex-wrap gap-1.5">
              <Mark ok={r.emailed} label="Email" /><Mark ok={r.pushed} label="Phone" /><Mark ok={r.seen} label="Seen" /><Mark ok={r.submitted} label="Submitted" />
            </span>
          </li>
        ))}
      </ul>
      {isDemo && <p className="border-t border-navy-100 px-3 py-2 text-xs text-ink-subtle">Example: the demo crew is made up, so no real emails are sent to them.</p>}
    </div>
  );
}
