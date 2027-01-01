import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router';
import { AppShell } from '@/components/ui/app-shell';
import { ExportPage } from './pages/AdminExport';
import { LateRemindersPage } from './pages/AdminLateReminders';
import { LogworkProjectsPage } from './pages/AdminLogworkProjects';
import { AdminProxyPage } from './pages/AdminProxy';
import { ApprovalPage } from './pages/ApprovalDetail';
import { ApprovalsPage } from './pages/Approvals';
import { AttendanceDetailPage } from './pages/AttendanceDetail';
import { EmployeesPage } from './pages/Employees';
import { HolidaysPage } from './pages/Holidays';
import { LogworkMonthRedirect, LogworkPage } from './pages/Logwork';
import { NotFoundPage } from './pages/NotFound';
import { OverviewPage } from './pages/overview/OverviewPage';
import { DayReportPage, ReportRedirect, WeekReportPage } from './pages/Report';
import { SettingsPage } from './pages/Settings';
import { TodayPage } from './pages/Today';
import { UnitsPage } from './pages/Units';
import { SessionProvider } from './session';

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <TodayPage /> },
      { path: '/logwork', element: <LogworkPage /> },
      { path: '/logwork/:month', element: <LogworkMonthRedirect /> },
      { path: '/cai-dat', element: <SettingsPage /> },
      { path: '/duyet', element: <ApprovalsPage /> },
      { path: '/duyet/:id', element: <ApprovalPage /> },
      { path: '/chi-tiet-cham-cong', element: <AttendanceDetailPage /> },
      { path: '/admin/cham-ho', element: <AdminProxyPage /> },
      { path: '/admin/xuat-cong', element: <ExportPage /> },
      { path: '/admin/nhac-di-muon', element: <LateRemindersPage /> },
      { path: '/admin/nhan-vien', element: <EmployeesPage /> },
      { path: '/admin/don-vi', element: <UnitsPage /> },
      { path: '/admin/ngay-le', element: <HolidaysPage /> },
      { path: '/admin/du-an-logwork', element: <LogworkProjectsPage /> },
      // Địa chỉ cũ, giữ cho bookmark (#298).
      { path: '/admin/hang-muc-logwork', element: <Navigate to="/admin/du-an-logwork" replace /> },
      { path: '/bao-cao/ngay/:date', element: <DayReportPage /> },
      { path: '/bao-cao/tuan/:date', element: <WeekReportPage /> },
      { path: '/bao-cao', element: <ReportRedirect /> },
      { path: '/tong-quan', element: <OverviewPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

const router = createBrowserRouter(routes);

export function App() {
  return (
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  );
}
