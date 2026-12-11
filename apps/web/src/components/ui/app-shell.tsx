import type { MeDto } from '@hr-portal/contract';
import BarChart3Icon from '~icons/solar/chart-2-linear';
import Building2Icon from '~icons/solar/buildings-2-linear';
import BuildingIcon from '~icons/solar/buildings-linear';
import CalendarDaysIcon from '~icons/solar/calendar-date-linear';
import ChevronDownIcon from '~icons/solar/alt-arrow-down-linear';
import ClipboardCheckIcon from '~icons/solar/clipboard-check-linear';
import ClipboardListIcon from '~icons/solar/clipboard-list-linear';
import Clock3Icon from '~icons/solar/clock-circle-linear';
import FileSpreadsheetIcon from '~icons/solar/file-spreadsheet-linear';
import FingerprintIcon from '~icons/solar/fingerprint-linear';
import LogOutIcon from '~icons/solar/logout-2-linear';
import MenuIcon from '~icons/solar/hamburger-menu-linear';
import MonitorIcon from '~icons/solar/monitor-linear';
import MoonIcon from '~icons/solar/moon-linear';
import SunIcon from '~icons/solar/sun-linear';
import TagsIcon from '~icons/solar/tag-linear';
import UserCheckIcon from '~icons/solar/user-check-linear';
import UsersIcon from '~icons/solar/users-group-rounded-linear';
import { Fragment, type ComponentType, type SVGProps } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { BrandMark } from '@/components/ui/brand-mark';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { initialsOf } from '@/lib/format';
import { ROLE_LABELS } from '@/lib/labels';
import { hasAdminRights } from '@/lib/roles';
import { useColorScheme, type ColorSchemePreference } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useMe } from '@/session';

export interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  group: 'Personal' | 'Management' | 'HR Admin' | 'Analytics';
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  end?: boolean;
}

/** Người xem vào được báo cáo: owner, Admin, CEO, hoặc Head có Unit (khớp `audienceFor` của API). */
function canSeeReports(me: MeDto): boolean {
  if (me.isOwner) return true;
  const e = me.employee;
  if (e === null) return false;
  return e.role === 'Admin' || e.role === 'CEO' || (e.role === 'Head' && e.unit !== null);
}

export function navItemsFor(me: MeDto): NavItem[] {
  const role = me.employee?.role;
  const items: NavItem[] = [
    { to: '/', label: 'Today', shortLabel: 'Today', group: 'Personal', Icon: Clock3Icon, end: true },
  ];
  // Trang Logwork của chính người xem (#59); người không phải logwork vẫn ghi tự nguyện được (ADR 0013).
  if (me.employee !== null) {
    items.push({ to: '/logwork', label: 'Logwork', shortLabel: 'Logwork', group: 'Personal', Icon: ClipboardListIcon });
  }
  if (canSeeReports(me)) {
    items.push({ to: '/tong-quan', label: 'Overview', shortLabel: 'Overview', group: 'Management', Icon: BuildingIcon });
  }
  // Mọi đơn do Admin hoặc CEO quyết; Head không duyệt gì.
  if (hasAdminRights(role)) {
    items.push({ to: '/duyet', label: 'Approvals', shortLabel: 'Approvals', group: 'Management', Icon: ClipboardCheckIcon });
  }
  // Khớp `attendanceScope` của API: Admin, CEO và Head tra Thiết bị bấm (ADR 0007); Head không có Unit thì thấy trạng thái trống.
  if (hasAdminRights(role) || role === 'Head') {
    items.push({ to: '/chi-tiet-cham-cong', label: 'Attendance detail', shortLabel: 'Attendance', group: 'Management', Icon: FingerprintIcon });
  }
  if (hasAdminRights(role)) {
    items.push(
      { to: '/admin/cham-ho', label: 'Proxy punch', shortLabel: 'Proxy', group: 'HR Admin', Icon: UserCheckIcon },
      { to: '/admin/xuat-cong', label: 'Export timesheet', shortLabel: 'Export', group: 'HR Admin', Icon: FileSpreadsheetIcon },
    );
  }
  // Khớp `canManageEmployees` của API: owner (kể cả khi không có hồ sơ), Admin và CEO.
  if (me.isOwner || hasAdminRights(role)) {
    items.push({ to: '/admin/nhan-vien', label: 'Employees', shortLabel: 'Employees', group: 'HR Admin', Icon: UsersIcon });
    items.push({ to: '/admin/don-vi', label: 'Units', shortLabel: 'Units', group: 'HR Admin', Icon: Building2Icon });
    items.push({ to: '/admin/ngay-le', label: 'Holidays', shortLabel: 'Holidays', group: 'HR Admin', Icon: CalendarDaysIcon });
  }
  if (hasAdminRights(role)) {
    items.push({ to: '/admin/hang-muc-logwork', label: 'Logwork categories', shortLabel: 'Categories', group: 'HR Admin', Icon: TagsIcon });
  }
  if (canSeeReports(me)) {
    items.push({ to: '/bao-cao', label: 'Reports', shortLabel: 'Reports', group: 'Analytics', Icon: BarChart3Icon });
  }
  return items;
}

interface Crumb {
  label: string;
  to?: string;
}

function breadcrumbsFor(pathname: string): Crumb[] {
  if (pathname === '/') return [{ label: 'Today' }];
  if (pathname === '/logwork' || pathname.startsWith('/logwork/')) return [{ label: 'Logwork' }];
  if (pathname === '/tong-quan') return [{ label: 'Overview' }];
  if (pathname === '/duyet') return [{ label: 'Approvals' }];
  if (pathname.startsWith('/duyet/')) return [{ label: 'Approvals', to: '/duyet' }, { label: 'Request details' }];
  if (pathname === '/chi-tiet-cham-cong') return [{ label: 'Attendance detail' }];
  if (pathname === '/admin/cham-ho') return [{ label: 'HR Admin' }, { label: 'Proxy punch' }];
  if (pathname === '/admin/xuat-cong') return [{ label: 'HR Admin' }, { label: 'Export timesheet' }];
  if (pathname === '/admin/nhan-vien') return [{ label: 'HR Admin' }, { label: 'Employees' }];
  if (pathname === '/admin/don-vi') return [{ label: 'HR Admin' }, { label: 'Units' }];
  if (pathname === '/admin/ngay-le') return [{ label: 'HR Admin' }, { label: 'Holidays' }];
  if (pathname === '/admin/hang-muc-logwork') return [{ label: 'HR Admin' }, { label: 'Logwork categories' }];
  if (pathname.startsWith('/bao-cao/ngay')) return [{ label: 'Reports', to: '/bao-cao' }, { label: 'Daily report' }];
  if (pathname.startsWith('/bao-cao/tuan')) return [{ label: 'Reports', to: '/bao-cao' }, { label: 'Weekly report' }];
  if (pathname.startsWith('/bao-cao')) return [{ label: 'Reports' }];
  return [{ label: 'HR Portal' }];
}

function roleSummary(me: MeDto): string {
  if (me.employee !== null) {
    const base = ROLE_LABELS[me.employee.role];
    return me.employee.unit ? `${base} · ${me.employee.unit}` : base;
  }
  return me.isOwner ? 'Owner' : 'External account';
}

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function SidebarNav({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();

  const groupOrder: NavItem['group'][] = ['Personal', 'Management', 'HR Admin', 'Analytics'];
  const grouped = groupOrder
    .map((group) => ({ group, items: items.filter((item) => item.group === group) }))
    .filter((g) => g.items.length > 0);

  return (
    <nav aria-label={isMobile ? 'Navigation menu' : 'Primary navigation'} className="flex flex-1 flex-col gap-1">
      {grouped.map(({ group, items: groupItems }) => (
        <SidebarGroup key={group} className="py-1.5">
          <SidebarGroupLabel className="label-caps text-label">
            {group}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {groupItems.map((item) => {
                const active = isNavItemActive(pathname, item);
                return (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={item.label}
                      className={cn(
                        'relative h-10 font-display text-[0.8125rem] font-medium tracking-[0.16em] text-sidebar-foreground uppercase transition-colors',
                        active &&
                          'font-semibold text-primary-ink after:absolute after:inset-x-2 after:bottom-0.5 after:h-px after:bg-primary-ink hover:text-primary-ink data-[active=true]:bg-transparent data-[active=true]:text-primary-ink data-[active=true]:hover:bg-sidebar-accent',
                      )}
                    >
                      <NavLink to={item.to} end={item.end} onClick={() => setOpenMobile(false)}>
                        <item.Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </nav>
  );
}

/** Thanh dưới chứa tối đa 5 ô; nhiều mục hơn thì giữ 4 mục đầu và gom phần còn lại vào drawer qua nút More. */
const BOTTOM_NAV_MAX = 5;

const bottomNavItemClass =
  'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-muted-foreground no-underline transition-colors hover:text-foreground';
const bottomNavActiveClass =
  'font-semibold text-primary-ink before:absolute before:top-0 before:left-1/2 before:h-0.5 before:w-8 before:-translate-x-1/2 before:bg-primary-ink';

function MobileBottomNav({ items }: { items: NavItem[] }) {
  const { isMobile, setOpenMobile } = useSidebar();
  const { pathname } = useLocation();
  if (!isMobile) return null;

  const overflow = items.length > BOTTOM_NAV_MAX;
  const visible = overflow ? items.slice(0, BOTTOM_NAV_MAX - 1) : items;
  const moreActive = overflow && items.slice(BOTTOM_NAV_MAX - 1).some((item) => isNavItemActive(pathname, item));

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="m-0 grid list-none auto-cols-fr grid-flow-col p-0">
        {visible.map((item) => (
          <li key={item.to} className="min-w-0">
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn(bottomNavItemClass, isActive && bottomNavActiveClass)}
            >
              <item.Icon className="size-5 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">{item.shortLabel}</span>
            </NavLink>
          </li>
        ))}
        {overflow && (
          <li className="min-w-0">
            <button
              type="button"
              onClick={() => setOpenMobile(true)}
              aria-current={moreActive ? 'page' : undefined}
              className={cn(bottomNavItemClass, 'cursor-pointer border-0 bg-transparent', moreActive && bottomNavActiveClass)}
            >
              <MenuIcon className="size-5 shrink-0" aria-hidden="true" />
              <span className="max-w-full truncate">More</span>
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}

function UserProfileMenu({ me, displayName, roleText }: { me: MeDto; displayName: string; roleText: string }) {
  const { preference, systemScheme, setPreference } = useColorScheme();
  const initials = initialsOf(displayName);
  const systemHint = systemScheme === 'dark' ? 'Dark' : 'Light';

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-2 rounded-md px-2 text-left hover:bg-accent"
          aria-label="Account and appearance"
        >
          <Avatar className="size-7 border border-border">
            <AvatarFallback className="bg-primary-soft text-xs font-semibold text-primary-soft-foreground">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="hidden min-w-0 flex-col items-start leading-tight sm:flex">
            <span className="max-w-36 truncate text-xs font-semibold text-foreground">{displayName}</span>
            <span className="max-w-36 truncate text-[11px] text-muted-foreground">{roleText}</span>
          </div>
          <ChevronDownIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">{displayName}</span>
            <span className="truncate text-xs text-muted-foreground">{me.upn}</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge variant="outline">{roleText}</Badge>
              {me.employee !== null && (
                <Badge variant="outline">
                  {me.employee.personnelId}
                </Badge>
              )}
            </div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Appearance</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={preference}
          onValueChange={(value) => setPreference(value as ColorSchemePreference)}
        >
          <DropdownMenuRadioItem value="system" className="gap-2">
            <MonitorIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>System ({systemHint})</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light" className="gap-2">
            <SunIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Light</span>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark" className="gap-2">
            <MoonIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Dark</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ShellLayout() {
  const me = useMe();
  const { pathname } = useLocation();
  const displayName = me.employee?.fullName ?? me.upn;
  const roleText = roleSummary(me);
  const items = navItemsFor(me);
  const crumbs = breadcrumbsFor(pathname);

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      <Sidebar collapsible="icon" className="border-r border-sidebar-border">
        <SidebarHeader className="h-14 justify-center border-b border-sidebar-border px-3 py-0 group-data-[collapsible=icon]:px-2">
          <Link
            to="/"
            className="flex items-center gap-2.5 rounded-md px-1 py-0.5 text-foreground group-data-[collapsible=icon]:px-0 no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandMark />
            <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
              <span className="truncate font-display text-sm font-bold tracking-[0.3em] text-foreground uppercase">HR Portal</span>
              <span className="label-caps truncate text-muted-foreground">Attendance Management</span>
            </div>
          </Link>
        </SidebarHeader>

        <SidebarContent className="px-1 py-2 group-data-[collapsible=icon]:px-0">
          <SidebarNav items={items} />
        </SidebarContent>

        <SidebarFooter className="border-t border-sidebar-border p-3 group-data-[collapsible=icon]:p-2">
          <div className="flex items-center gap-2 rounded-md border border-sidebar-border px-2.5 py-2 text-xs text-muted-foreground group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:border-0 group-data-[collapsible=icon]:p-0">
            <span className="size-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
            <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              <p className="label-caps truncate text-subtle-foreground">Vietnam Time (GMT+7)</p>
              <p className="truncate text-[11px] text-muted-foreground">{roleText}</p>
            </div>
          </div>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <div className="relative flex min-h-svh min-w-0 flex-1 flex-col bg-background">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <SidebarTrigger className="-ml-1 text-muted-foreground hover:text-foreground" aria-label="Toggle navigation sidebar" />
            <Separator orientation="vertical" className="h-4" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                {crumbs.map((crumb, index) => {
                  const isLast = index === crumbs.length - 1;
                  return (
                    <Fragment key={`${crumb.label}-${index}`}>
                      {index > 0 && <BreadcrumbSeparator />}
                      <BreadcrumbItem className="min-w-0">
                        {isLast ? (
                          <BreadcrumbPage className="truncate font-medium text-foreground">{crumb.label}</BreadcrumbPage>
                        ) : crumb.to ? (
                          <BreadcrumbLink asChild>
                            <Link to={crumb.to} className="truncate text-muted-foreground hover:text-foreground">
                              {crumb.label}
                            </Link>
                          </BreadcrumbLink>
                        ) : (
                          <span className="truncate text-muted-foreground">{crumb.label}</span>
                        )}
                      </BreadcrumbItem>
                    </Fragment>
                  );
                })}
              </BreadcrumbList>
            </Breadcrumb>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <UserProfileMenu me={me} displayName={displayName} roleText={roleText} />
            <Separator orientation="vertical" className="hidden h-5 sm:block" />
            <form method="post" action="/auth/logout">
              <Button type="submit" variant="outline" size="sm" className="h-9 gap-1.5 px-2.5 sm:px-3">
                <LogOutIcon className="size-3.5" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Sign out</span>
              </Button>
            </form>
          </div>
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-10 lg:px-8 lg:py-7"
        >
          <Outlet />
        </main>
      </div>

      <MobileBottomNav items={items} />
      <Toaster />
    </>
  );
}

/**
 * Khung ứng dụng theo hướng Event Display (DESIGN.md).
 * - Desktop (`>= 768px`): Collapsible Sidebar bên trái + Sticky Topbar với Breadcrumb, Profile/Theme menu & Đăng xuất.
 * - Mobile (`< 768px`): Topbar gọn + Drawer menu + Bottom Navigation bar vừa tầm ngón cái.
 */
export function AppShell() {
  return (
    <SidebarProvider>
      <ShellLayout />
    </SidebarProvider>
  );
}
