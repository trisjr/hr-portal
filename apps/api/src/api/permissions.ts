import type { ViewerPermissions } from '@hr-portal/contract';
import { canSeeMyMonth } from '../my-month/my-month.js';
import { hasAdminRights } from '../shared/model/employee.js';
import { audienceFor } from '../site/reports.js';
import type { Viewer } from '../site/viewer.js';
import { attendanceScope } from './attendance-detail.js';
import { canManageEmployees } from './employees.js';

/** Quyền gửi cho web qua `/api/me`; chỉ gọi lại các quy tắc route đang dùng, không thêm quy tắc mới. */
export function permissionsOf(viewer: Viewer): ViewerPermissions {
  return {
    adminRights: viewer.employee !== null && hasAdminRights(viewer.employee.role),
    manageHrData: canManageEmployees(viewer),
    seeReports: audienceFor(viewer) !== null,
    seeAttendanceDetail: attendanceScope(viewer.employee) !== null,
    seeMyMonth: canSeeMyMonth(viewer),
  };
}
