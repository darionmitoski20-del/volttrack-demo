import { useState } from 'react';
import { useMyAssignedSites } from '@/hooks/useAssignments';
import { useBenderEnabled, useTimeMode } from '@/hooks/useCompany';
import { useAuth } from '@/features/auth/AuthProvider';
import { useCompanyContext } from '@/hooks/useCompanyContext';
import { useTimeEntries } from '@/hooks/useTimeEntries';
import { useMyHoursSummary } from '@/hooks/useMyHoursSummary';
import type { TimeEntryDetail } from '@/hooks/types';
import { EmployeeDesktopHome } from '@/components/dashboard/EmployeeDesktopHome';
import { CorrectionRequestModal } from '@/components/forms/CorrectionRequestModal';
import { useCorrections } from '@/hooks/useCorrections';
import { AddHoursModal } from '@/components/forms/AddHoursModal';
import { EditMyEntryModal } from '@/components/forms/EditMyEntryModal';
import { useSchedule, fmtTime } from '@/hooks/useSchedule';

export function EmployeeDashboardPage() {
  const [showAddHours, setShowAddHours] = useState(false);
  const [showCorrection, setShowCorrection] = useState(false);
  const [editing, setEditing] = useState<TimeEntryDetail | null>(null);
  const timeMode = useTimeMode();
  const myRequests = useCorrections();
  const { profile } = useAuth();
  const { timezone, userId } = useCompanyContext();
  const summary = useMyHoursSummary();
  const recent = useTimeEntries({ employeeId: userId });
  const sites = useMyAssignedSites();
  const benderEnabled = useBenderEnabled();

  const firstName = (profile?.full_name ?? '').split(' ')[0] || 'there';
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: timezone });
  // Today's schedule wins. Without one we still show a site, and say why it is shown.
  const todaySchedule = useSchedule(todayKey, todayKey);
  const myToday = (todaySchedule.data ?? []).find((d) => d.crew.some((c) => c.user_id === userId));
  const lastSite = recent.data?.[0]?.job_site_id ?? null;
  const activeSites = (sites.data ?? []).filter((x) => x.status === 'active' || x.status === 'planned');
  const fallbackSite = activeSites.find((x) => x.id === lastSite) ?? activeSites[0] ?? (sites.data ?? []).find((x) => x.id === lastSite) ?? null;
  const scheduledSite = myToday
    ? (sites.data ?? []).find((x) => x.id === myToday.job_site_id) ?? (myToday.site ? { ...myToday.site, status: 'active' } : null)
    : null;
  const site = scheduledSite ?? fallbackSite;
  const siteLabel = scheduledSite
    ? `Scheduled today · starts ${fmtTime(myToday!.start_time)}`
    : site && site.id === lastSite
      ? 'Last site you worked at · nothing scheduled today'
      : 'Your assigned site · nothing scheduled today';

  return (
    <>
      <EmployeeDesktopHome
        firstName={firstName}
        timezone={timezone}
        todayMinutes={summary.data?.todayMinutes ?? 0}
        mode={timeMode}
        site={site as Parameters<typeof EmployeeDesktopHome>[0]['site']}
        siteLabel={siteLabel}
        benderEnabled={benderEnabled}
        recent={recent.data ?? []}
        onAddHours={() => setShowAddHours(true)}
        onCorrection={() => setShowCorrection(true)}
        onEdit={setEditing}
        pendingRequests={(myRequests.data ?? []).filter((r) => r.status === 'pending' && r.employee_id === userId).length}
      />
      <CorrectionRequestModal open={showCorrection} onClose={() => setShowCorrection(false)} />
      <AddHoursModal open={showAddHours} onClose={() => setShowAddHours(false)} />
      <EditMyEntryModal entry={editing} onClose={() => setEditing(null)} />
    </>
  );
}
