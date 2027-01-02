// `MeDto` mẫu theo người xem, dùng chung cho test và các trang dev ở `src/dev`. Chỉ `import type` từ contract, không
// import thư viện test và không đọc đồng hồ, để trang dev dùng được.
import type { MeDto } from '@hr-portal/contract';
import { ALL_RIGHTS, CEO_RIGHTS, HEAD_RIGHTS, MEMBER_RIGHTS, OWNER_RIGHTS } from '@/test-permissions';

/** Người xem: vai trong hồ sơ nhân viên, hoặc owner không có hồ sơ. */
export type Viewer = 'Member' | 'Head' | 'Admin' | 'CEO' | 'owner';

const DEFAULTS: Record<Viewer, MeDto> = {
  Member: {
    upn: 'a@x.vn',
    isOwner: false,
    can: MEMBER_RIGHTS,
    employee: { personnelId: 'P1', fullName: 'Nguyễn Văn A', role: 'Member', unit: null },
  },
  Head: {
    upn: 'head@x.vn',
    isOwner: false,
    can: HEAD_RIGHTS,
    employee: { personnelId: 'TNM010', fullName: 'Phạm Head Ocean', role: 'Head', unit: 'Ocean' },
  },
  Admin: {
    upn: 'admin@x.vn',
    isOwner: false,
    can: ALL_RIGHTS,
    employee: { personnelId: 'TNM020', fullName: 'Hoàng Admin 1', role: 'Admin', unit: null },
  },
  CEO: {
    upn: 'ceo@x.vn',
    isOwner: false,
    can: CEO_RIGHTS,
    employee: { personnelId: 'TNM030', fullName: 'Ngô CEO', role: 'CEO', unit: null },
  },
  // Owner không có hồ sơ nhân viên: không có SSE, không quyết được đơn, không vào được Attendance detail.
  owner: { upn: 'owner@x.vn', isOwner: true, can: OWNER_RIGHTS, employee: null },
};

/** `MeDto` của `viewer` với `can` đúng vai; `over` đè từng trường. */
export function meDto(viewer: Viewer = 'Member', over: Partial<MeDto> = {}): MeDto {
  return { ...DEFAULTS[viewer], ...over };
}

export const memberMe = meDto('Member');
export const headMe = meDto('Head');
export const adminMe = meDto('Admin');
export const ceoMe = meDto('CEO');
export const ownerMe = meDto('owner');
