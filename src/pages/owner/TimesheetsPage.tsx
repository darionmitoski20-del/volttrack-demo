import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { TimeEntriesPage } from './TimeEntriesPage';
import { CalendarCheck, CheckCheck, Check, X, Send } from 'lucide-react';
import { formatWeekLabel, formatDuration } from '@/lib/datetime';
import type { TimesheetStatus } from '@/lib/database.types';
import { useTimesheets, useReviewTimesheet, useRequestTimesheetSubmission } from '@/hooks/useTimesheets';
import type { TimesheetWithProfile } from '@/hooks/types';
import { PageHeader, Avatar, TimesheetStatusBadge } from '@/components/ui/widgets';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { QueryBoundary, EmptyState } from '@/components/ui/states';
import { useScope, useManagers } from '@/hooks/useManagers';
import { useEmployees } from '@/hooks/useEmployees';
import { CorrectionRequestsCard } from '@/components/CorrectionRequestsCard';
import { useToast } from '@/components/ui/Toast';
import { ReviewTimesheetModal } from '@/components/forms/ReviewTimesheetModal';

const TABS: { key: 'submitted' | 'all' | 'approved' | 'rejected'; label: string }[] = [
  { key: 'submitted', label: 'Awaiting review' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

export function TimesheetsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'shifts' ? 'shifts' : 'weekly';
  const switcher = (
    <div className="mb-4 inline-flex rounded-xl bg-navy-50 p-1" role="tablist" aria-label="Timesheets view">
      {([['weekly', 'Weekly timesheets'], ['shifts', 'All shifts']] as const).map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={view === k}
          onClick={() => setParams(k === 'shifts' ? { view: 'shifts' } : {}, { replace: true })}
          className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${view === k ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return view === 'shifts' ? <TimeEntriesPage switcher={switcher} /> : <WeeklyTimesheets switcher={switcher} />;
}

function WeeklyTimesheets({ switcher }: { switcher: React.ReactNode }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('submitted');
  const statuses: TimesheetStatus[] | undefined =
    tab === 'all' ? undefined : tab === 'submitted' ? ['submitted'] : [tab];
  const scope = useScope();
  const all = useTimesheets(statuses);
  const timesheets = { ...all, data: all.data?.filter((t) => scope.mine(t.employee_id)) } as typeof all;   // a manager: only his people, not his own
  // owner: who looks at these hours first
  const managers = useManagers();
  const crew = useEmployees({ includeRemoved: true });
  const firstLook = (employeeId: string) => {
    const boss = crew.data?.find((m) => m.user_id === employeeId)?.manager_id;
    if (!scope.isOwner || !boss || !managers.data?.some((g) => g.user_id === boss && g.perms.includes('hours'))) return null;
    return crew.data?.find((m) => m.user_id === boss)?.profile.full_name ?? null;
  };
  const review = useReviewTimesheet();
  const request = useRequestTimesheetSubmission();
  const [reviewing, setReviewing] = useState<TimesheetWithProfile | null>(null);

  const submitted = useMemo(
    () => (all.data ?? []).filter((t) => t.status === 'submitted' && scope.mine(t.employee_id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all.data, scope.mine],
  );

  const { showToast } = useToast();

  // One failing timesheet should not stop the rest, and the owner should hear about it.
  const approveAll = async () => {
    const results = await Promise.allSettled(
      submitted.map((t) => review.mutateAsync({ id: t.id, approve: true })),
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed > 0) {
      showToast(
        'Some timesheets were not approved',
        `${failed} of ${submitted.length} could not be approved. Try again or open them one by one.`,
      );
    }
  };

  return (
    <div>
      <PageHeader
        title={scope.isOwner ? 'Timesheets' : 'Crew hours'}
        subtitle={scope.isOwner ? 'Review weekly hours and approve payroll.' : 'Approve the weekly hours of your people.'}
        actions={
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              variant="secondary"
              className="flex-1 whitespace-nowrap px-3 sm:flex-none sm:px-4"
              icon={<Send className="h-4 w-4" />}
              loading={request.isPending}
              onClick={() => request.mutate(undefined)}
            >
              <span className="sm:hidden">Request hours</span>
              <span className="hidden sm:inline">Request submissions</span>
            </Button>
            {tab === 'submitted' && submitted.length > 0 ? (
              <Button
                variant="success"
                className="flex-1 whitespace-nowrap px-3 sm:flex-none sm:px-4"
                icon={<CheckCheck className="h-4 w-4" />}
                loading={review.isPending}
                onClick={approveAll}
              >
                Approve all ({submitted.length})
              </Button>
            ) : undefined}
          </div>
        }
      />

      {switcher}
      {!scope.isOwner && <CorrectionRequestsCard />}

      <div className="mb-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={
              'whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-medium sm:px-3.5 transition-colors ' +
              (tab === t.key ? 'bg-navy-900 text-white' : 'bg-white text-ink-muted hover:bg-navy-100')
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      <QueryBoundary
        query={timesheets}
        isEmpty={(d) => d.length === 0}
        empty={
          <Card>
            <EmptyState
              icon={CalendarCheck}
              title="Nothing here"
              description="Submitted timesheets will appear for your review."
            />
          </Card>
        }
      >
        {(rows) => (
          <div className="space-y-2.5">
            {rows.map((t) => (
              <Card key={t.id} className="p-4">
                <div className="flex items-center gap-3">
                  <Avatar name={t.profile?.full_name ?? '—'} id={t.profile?.id} />
                  <button className="min-w-0 flex-1 text-left" onClick={() => setReviewing(t)}>
                    <p className="truncate text-sm font-medium text-ink">{t.profile?.full_name ?? 'Unknown'}</p>
                    <p className="text-xs text-ink-muted">
                      {formatWeekLabel(t.week_start)} · {formatDuration(t.regular_minutes + t.overtime_minutes)}
                      {t.overtime_minutes > 0 && (
                        <span className="text-orange-600"> · {formatDuration(t.overtime_minutes)} OT</span>
                      )}
                    </p>
                    {t.status === 'submitted' && firstLook(t.employee_id) && <p className="text-xs text-ink-muted">Sent to {firstLook(t.employee_id)}</p>}
                    {(t.status === 'approved' || t.status === 'rejected') && t.reviewer && (
                      <p className="text-xs text-ink-muted">{t.status === 'approved' ? 'Approved' : 'Sent back'} by {t.reviewed_by === scope.userId ? 'you' : t.reviewer.full_name}</p>
                    )}
                  </button>
                  {t.status === 'submitted' ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        aria-label="Reject"
                        onClick={() => setReviewing(t)}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-red-50 text-red-600 transition-colors hover:bg-red-100 active:scale-95"
                      >
                        <X className="h-4.5 w-4.5" />
                      </button>
                      <button
                        aria-label="Approve"
                        disabled={review.isPending}
                        onClick={() => review.mutate({ id: t.id, approve: true })}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm transition-colors hover:bg-emerald-600 active:scale-95 disabled:opacity-50"
                      >
                        <Check className="h-5 w-5" />
                      </button>
                    </div>
                  ) : (
                    <TimesheetStatusBadge status={t.status} />
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </QueryBoundary>

      <ReviewTimesheetModal timesheet={reviewing} onClose={() => setReviewing(null)} />
    </div>
  );
}
