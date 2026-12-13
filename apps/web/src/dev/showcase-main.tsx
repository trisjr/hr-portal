import type { MeDto } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppShell } from '@/components/ui/app-shell';
import { SessionProvider } from '@/session';
import '@/styles/index.css';
import { UiShowcase } from './UiShowcase';

/**
 * Điểm vào chỉ dùng ở dev (`/ui-showcase.html?role=Admin|Head|CEO|Member|owner&theme=light|dark`): giả `/api/me`, dựng khung thật
 * quanh trang xem thử. Không nằm trong bản build vì Vite build chỉ lấy `index.html`.
 */
const params = new URLSearchParams(window.location.search);
const role = params.get('role') ?? 'Admin';
const theme = params.get('theme');
// useColorScheme đọc lựa chọn từ localStorage, nên đặt ở đó để ảnh chụp tự động xem được cả hai theme.
if (theme === 'light' || theme === 'dark') window.localStorage.setItem('color-scheme', theme);
/** Quyền `/api/me` giả theo vai trong `?role=`; vai lạ thì không có quyền gì. */
const CAN: Record<string, MeDto['can']> = {
  Admin: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  CEO: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  Head: { adminRights: false, manageHrData: false, seeReports: true, seeAttendanceDetail: true },
  owner: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false },
};
const can = CAN[role] ?? { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false };
const me =
  role === 'owner'
    ? { upn: 'owner@tenomad.vn', isOwner: true, can, employee: null }
    : { upn: 'anh@tenomad.vn', isOwner: false, can, employee: { personnelId: 'E001', fullName: 'Nguyễn Văn Ánh', role, unit: 'Kỹ thuật' } };
window.fetch = () => Promise.resolve(new Response(JSON.stringify(me), { status: 200 }));

const router = createMemoryRouter([{ element: <AppShell />, children: [{ path: '*', element: <UiShowcase /> }] }]);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
