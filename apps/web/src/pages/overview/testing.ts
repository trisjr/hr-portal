// Chỉ test dùng: dữ liệu mẫu cho các test của trang Overview, mỗi khối một file test.
import type { MeDto, OverviewDto } from '@hr-portal/contract';

export const adminMe: MeDto = {
  upn: 'admin@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM020', fullName: 'Hoàng Admin 1', role: 'Admin', unit: null },
};
export const ceoMe: MeDto = {
  upn: 'ceo@x.vn',
  isOwner: false,
  can: { adminRights: true, manageHrData: true, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM030', fullName: 'Ngô CEO', role: 'CEO', unit: null },
};
export const headMe: MeDto = {
  upn: 'head@x.vn',
  isOwner: false,
  can: { adminRights: false, manageHrData: false, seeReports: true, seeAttendanceDetail: true },
  employee: { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', role: 'Head', unit: 'Ocean' },
};
/** Owner không có hồ sơ nhân viên: không có SSE, không quyết được đơn, không vào được Attendance detail. */
export const ownerMe: MeDto = { upn: 'owner@x.vn', isOwner: true, can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false }, employee: null };

type Working = Extract<OverviewDto['rightNow'], { kind: 'working' }>;

/** Khối Right now của một ngày làm việc lúc 09:10 (sau 08:30: ô là ca vắng chờ quyết). */
export function workingRightNow(over: Partial<Working> = {}): Working {
  return {
    kind: 'working',
    mustPunch: 24,
    checkedIn: 19,
    notCheckedOut: 17,
    late: { total: 2, graced: 1 },
    absence: { P: 2, Ô: 0, KL: 1, Ro: 1 },
    missingEntries: 3,
    openShifts: 30,
    notYetIn: {
      phase: 'absent',
      total: 2,
      people: [
        { personnelId: 'TNM003', fullName: 'Lê Văn C', shift: 'MORNING' },
        { personnelId: 'TNM002', fullName: 'Trần Thị B', shift: 'MORNING' },
      ],
    },
    ...over,
  };
}

/** Overview toàn công ty, Thứ 4 09/12/2026, dựng lúc 09:10 giờ VN. */
export function overviewDto(over: Partial<OverviewDto> = {}): OverviewDto {
  return {
    date: '2026-12-09',
    generatedAt: '2026-12-09T02:10:00.000Z',
    unit: null,
    rightNow: workingRightNow(),
    trend: { onTime: { value: null } },
    repeatViolators: [],
    ...over,
  };
}
