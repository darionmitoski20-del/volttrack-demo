import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { RouteError } from '@/components/RouteError';
import { useAuth } from '@/features/auth/AuthProvider';
import { ProtectedRoute, RequireCompany, RoleRoute } from '@/routes/guards';
import { AppShell } from '@/components/layout/AppShell';
import { RequireBids } from '@/components/layout/RequireBids';
import { RequireBender } from '@/components/layout/RequireBender';
import { RequirePerm } from '@/components/layout/RequirePerm';
import { MyCrewPage } from '@/pages/manager/MyCrewPage';

// Auth pages
import { SignIn } from '@/pages/auth/SignIn';
import { CreateCompany } from '@/pages/auth/CreateCompany';
import { ResetPassword } from '@/pages/auth/ResetPassword';
import { AcceptInvitation } from '@/pages/auth/AcceptInvitation';
import { ClientEntry } from '@/pages/auth/ClientEntry';
import { UnknownPath } from '@/features/clients/UnknownPath';

// Owner pages
import { OwnerDashboardPage } from '@/pages/owner/OwnerDashboardPage';
import { EmployeesPage } from '@/pages/owner/EmployeesPage';
import { JobSitesPage } from '@/pages/owner/JobSitesPage';
import { JobSiteDetailPage } from '@/pages/owner/JobSiteDetailPage';
import { TimesheetsPage } from '@/pages/owner/TimesheetsPage';
import { MaterialsPage } from '@/pages/owner/MaterialsPage';
import { InspectionsPage } from '@/pages/shared/InspectionsPage';
import { BidsPage } from '@/pages/owner/BidsPage';
import { PunchListPage } from '@/pages/shared/PunchListPage';
import { PanelsPage } from '@/pages/shared/PanelsPage';
import { BidDetailPage } from '@/pages/owner/BidDetailPage';
import { ReportsPage } from '@/pages/owner/ReportsPage';
import { SettingsPage } from '@/pages/owner/SettingsPage';
import { OwnerProfilePage } from '@/pages/owner/OwnerProfilePage';

// Employee pages
import { EmployeeDashboardPage } from '@/pages/employee/EmployeeDashboardPage';
import { MyTimeEntriesPage } from '@/pages/employee/MyTimeEntriesPage';
import { BenderPage } from '@/pages/employee/BenderPage';
import { MyVehiclePage } from '@/pages/employee/MyVehiclePage';
import { AskVoltPage } from '@/pages/AskVoltPage';
import { GaragePage } from '@/pages/GaragePage';
import { SchedulePage, CrewSchedulePage } from '@/pages/SchedulePage';
import { VehiclesPage } from '@/pages/owner/VehiclesPage';
import { MyTimesheetsPage } from '@/pages/employee/MyTimesheetsPage';
import { EmployeeJobSitesPage } from '@/pages/employee/EmployeeJobSitesPage';
import { EmployeeProfilePage } from '@/pages/employee/EmployeeProfilePage';
import { CalendarPage } from '@/pages/employee/CalendarPage';
import { ChatPage } from '@/pages/shared/ChatPage';
import { LiveHoursPage } from '@/pages/owner/LiveHoursPage';
import { AnalysisPage } from '@/pages/owner/AnalysisPage';
import { EmployeeStatsPage } from '@/pages/employee/EmployeeStatsPage';
import { EmployeeMaterialsPage } from '@/pages/employee/EmployeeMaterialsPage';
import { EmployeeDetailPage } from '@/pages/owner/EmployeeDetailPage';
import { PlanReaderPage } from '@/pages/shared/PlanReaderPage';

function HomeRedirect() {
  const { role } = useAuth();
  if (role === 'owner') return <Navigate to="/app" replace />;
  return <Navigate to="/me" replace />;
}

const router = createBrowserRouter([
  // Public / auth routes
  { path: '/signin', element: <SignIn />, errorElement: <RouteError /> },
  { path: '/create-company', element: <CreateCompany /> },
  { path: '/reset-password', element: <ResetPassword /> },
  { path: '/accept-invitation', element: <AcceptInvitation /> },
  { path: '/c/:token', element: <ClientEntry /> },

  // Authenticated routes
  {
    element: <ProtectedRoute />,
    errorElement: <RouteError />,
    children: [
      {
        element: <RequireCompany />,
        children: [
          // Root → role-based redirect
          { path: '/', element: <HomeRedirect /> },

          // Owner workspace (/app/*)
          {
            path: '/app',
            element: <RoleRoute role="owner" />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { index: true, element: <OwnerDashboardPage /> },
                  { path: 'employees', element: <EmployeesPage /> },
                  { path: 'employees/:id', element: <EmployeeDetailPage /> },
                  { path: 'job-sites', element: <JobSitesPage /> },
                  { path: 'job-sites/:id', element: <JobSiteDetailPage /> },
                  { path: 'job-sites/:id/plans', element: <PlanReaderPage /> }, { path: 'job-sites/:id/punch', element: <PunchListPage /> }, { path: 'job-sites/:id/panels', element: <PanelsPage /> },
                  {
                    element: <RequireBids />,
                    children: [
                      { path: 'bids', element: <BidsPage /> },
                      { path: 'bids/:id', element: <BidDetailPage /> },
                      { path: 'bids/:id/plans', element: <PlanReaderPage /> },
                    ],
                  },
                  { path: 'time-entries', element: <Navigate to="/app/timesheets?view=shifts" replace /> },
                  { path: 'timesheets', element: <TimesheetsPage /> },
                  { path: 'inspections', element: <InspectionsPage /> },
                  { path: 'materials', element: <MaterialsPage /> },
                  { path: 'vehicles', element: <VehiclesPage /> },
                  { path: 'ask', element: <AskVoltPage /> },
                  { path: 'storage', element: <GaragePage /> },
                  { path: 'garage', element: <Navigate to="/app/storage" replace /> },
                  { path: 'schedule', element: <SchedulePage /> },
                  { path: 'reports', element: <ReportsPage /> },
                  { path: 'live-hours', element: <LiveHoursPage /> },
                  { path: 'analysis', element: <AnalysisPage /> },
                  { path: 'chat', element: <ChatPage /> },
                  { path: 'settings', element: <SettingsPage /> },
                  { path: 'profile', element: <OwnerProfilePage /> },
                ],
              },
            ],
          },

          // Employee workspace (/me/*)
          {
            path: '/me',
            element: <RoleRoute role="employee" />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { index: true, element: <EmployeeDashboardPage /> },
                  { path: 'time-entries', element: <MyTimeEntriesPage /> },
                  { path: 'timesheets', element: <MyTimesheetsPage /> },
                  { path: 'calendar', element: <CalendarPage /> },
                  { path: 'job-sites', element: <EmployeeJobSitesPage /> },
                  { path: 'job-sites/:id/plans', element: <PlanReaderPage /> }, { path: 'job-sites/:id/punch', element: <PunchListPage /> }, { path: 'job-sites/:id/panels', element: <PanelsPage /> },
                  { path: 'chat', element: <ChatPage /> },
                  { path: 'inspections', element: <InspectionsPage /> },
                  { path: 'materials', element: <EmployeeMaterialsPage /> },
                  {
                    element: <RequireBender />,
                    children: [
                      { path: 'bender', element: <BenderPage /> },
                    ],
                  },
                  { path: 'vehicle', element: <MyVehiclePage /> },
                  { path: 'ask', element: <AskVoltPage /> },
                  { path: 'storage', element: <GaragePage /> },
                  { path: 'garage', element: <Navigate to="/me/storage" replace /> },
                  { path: 'schedule', element: <SchedulePage /> },
                  // a manager's pages, each with its own right
                  { element: <RequirePerm />, children: [{ path: 'crew', element: <MyCrewPage /> }] },
                  { element: <RequirePerm perm="hours" />, children: [{ path: 'crew/hours', element: <TimesheetsPage /> }] },
                  { element: <RequirePerm perm="schedule" />, children: [{ path: 'crew/schedule', element: <CrewSchedulePage /> }] },
                  { path: 'stats', element: <EmployeeStatsPage /> },
                  { path: 'profile', element: <EmployeeProfilePage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },

  // Catch-all
  { path: '*', element: <UnknownPath />, errorElement: <RouteError /> },
], {
  // Lets the app live under a sub-path such as /volttrack/ on GitHub Pages.
  basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
});

export default function App() {
  return <RouterProvider router={router} />;
}
