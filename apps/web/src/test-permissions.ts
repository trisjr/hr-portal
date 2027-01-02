// Bộ quyền mẫu (`MeDto.can`) cho test và các trang dev ở `src/dev`. Không import thư viện test để trang dev dùng được.
import type { ViewerPermissions } from '@hr-portal/contract';

/** Người không có quyền nào, không phải chấm công. */
export const NO_RIGHTS: ViewerPermissions = { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: false, seeMyMonth: false };
/** Member phải chấm công. */
export const MEMBER_RIGHTS: ViewerPermissions = { ...NO_RIGHTS, seeMyMonth: true };
/** Admin phải chấm công. */
export const ALL_RIGHTS: ViewerPermissions = { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true, seeMyMonth: true };
/** CEO: như Admin, không phải chấm công. */
export const CEO_RIGHTS: ViewerPermissions = { ...ALL_RIGHTS, seeMyMonth: false };
/** Head có Unit, phải chấm công: xem Overview, báo cáo và Attendance detail. */
export const HEAD_RIGHTS: ViewerPermissions = { ...NO_RIGHTS, seeReports: true, seeAttendanceDetail: true, seeMyMonth: true };
/** Owner không có hồ sơ nhân viên: quản lý dữ liệu nhân sự và xem báo cáo, không vào được Attendance detail. */
export const OWNER_RIGHTS: ViewerPermissions = { ...NO_RIGHTS, manageHrData: true, seeReports: true };
