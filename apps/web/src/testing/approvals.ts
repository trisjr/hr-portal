// Đơn và chi tiết đơn mẫu, dùng chung cho test và các trang dev ở `src/dev`. Chỉ `import type` từ contract, không import
// thư viện test và không đọc đồng hồ: ngày giờ mặc định cố định (Thứ 2 30/11/2026), trang dev tự truyền ngày của mình.
import type { ApprovalViewDto, HrRequestDto } from '@hr-portal/contract';

type Decided = Extract<ApprovalViewDto['state'], { kind: 'decided' }>;

/** Đơn còn chờ, quyết được. */
export const PENDING: ApprovalViewDto['state'] = { kind: 'pending', approveBlocked: null, heldBy: null };

/** Đơn đã quyết lúc 10:30 giờ VN (03:30Z). */
export const decidedState = (status: Decided['status'], over: Partial<Omit<Decided, 'kind' | 'status'>> = {}): Decided => ({
  kind: 'decided',
  status,
  decidedByName: 'Trần Thị Admin',
  decidedAt: '2026-11-30T03:30:00.000Z',
  canReopen: false,
  ...over,
});

/** Đơn xin ân hạn đi muộn ca sáng, còn mở. */
export const hrRequest = (over: Partial<HrRequestDto> = {}): HrRequestDto => ({
  requestId: 'R1',
  type: 'LATE_GRACE',
  personnelId: 'P1',
  workDate: '2026-11-30',
  shift: 'MORNING',
  reason: 'Kẹt xe',
  note: null,
  status: 'OPEN',
  approver: 'A1',
  decidedBy: null,
  decidedAt: null,
  submitDeadline: null,
  createdAt: '2026-11-30T01:00:00.000Z',
  version: 3,
  absence: null,
  ...over,
});

/** Chi tiết đơn đang chờ; người nộp mới có mốc In sáng lúc 09:15 giờ VN (02:15Z). */
export const approvalView = (over: Partial<ApprovalViewDto> = {}): ApprovalViewDto => ({
  request: hrRequest(),
  requester: { personnelId: 'P1', fullName: 'Nguyễn Văn A', unit: 'Dev' },
  punches: {
    inMorning: '2026-11-30T02:15:00.000Z',
    outMorning: null,
    inAfternoon: null,
    outAfternoon: null,
  },
  state: PENDING,
  ...over,
});
