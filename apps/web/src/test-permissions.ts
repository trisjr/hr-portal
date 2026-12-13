// Bộ quyền mẫu (`MeDto.can`) cho test và các trang dev ở `src/dev`. Không import thư viện test để trang dev dùng được.
import type { ViewerPermissions } from '@hr-portal/contract';

/** Member, hoặc người không có quyền quản lý nào. */
export const NO_RIGHTS: ViewerPermissions = { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false };
/** Admin và CEO. */
export const ALL_RIGHTS: ViewerPermissions = { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true };
/** Head có Unit: xem Overview, báo cáo và Attendance detail. */
export const HEAD_RIGHTS: ViewerPermissions = { ...NO_RIGHTS, seeReports: true, seeAttendanceDetail: true };
/** Owner không có hồ sơ nhân viên: quản lý dữ liệu nhân sự và xem báo cáo, không vào được Attendance detail. */
export const OWNER_RIGHTS: ViewerPermissions = { ...NO_RIGHTS, manageHrData: true, seeReports: true };
