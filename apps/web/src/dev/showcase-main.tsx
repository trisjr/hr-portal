import type { MeDto, Role } from '@hr-portal/contract';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { AppShell } from '@/components/ui/app-shell';
import { SessionProvider } from '@/session';
import { meDto } from '@/testing/me';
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
const profile = (role: Role) => ({ personnelId: 'E001', fullName: 'Nguyễn Văn Ánh', role, unit: 'Kỹ thuật' });
/** Người xem giả theo `?role=`, mỗi người kèm đúng quyền `/api/me` gửi; giá trị lạ thì là Member. */
const VIEWERS: Record<string, MeDto> = {
  Admin: meDto('Admin', { upn: 'anh@tenomad.vn', employee: profile('Admin') }),
  CEO: meDto('CEO', { upn: 'anh@tenomad.vn', employee: profile('CEO') }),
  Head: meDto('Head', { upn: 'anh@tenomad.vn', employee: profile('Head') }),
  Member: meDto('Member', { upn: 'anh@tenomad.vn', employee: profile('Member') }),
  owner: meDto('owner', { upn: 'owner@tenomad.vn' }),
};
const me = VIEWERS[role] ?? VIEWERS.Member;
window.fetch = () => Promise.resolve(new Response(JSON.stringify(me), { status: 200 }));

const router = createMemoryRouter([{ element: <AppShell />, children: [{ path: '*', element: <UiShowcase /> }] }]);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  </StrictMode>,
);
