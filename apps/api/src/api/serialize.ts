import type {
  ActionResultDto,
  ApprovalPunchesDto,
  ApprovalViewDto,
  CheckInViewDto,
  CheckOutViewDto,
  HrRequestDto,
  LogworkEditorDto,
  LogworkDraftDto,
  LogworkEntryDto,
  ViewDto,
} from '@hr-portal/contract';
import type {
  ActionResult,
  ApprovalPunches,
  ApprovalView,
  CheckInView,
  CheckOutView,
  LogworkEditor,
  View,
} from '../bot/view.js';
import type { LogworkDraft, LogworkEntry } from '../shared/model/logwork.js';
import type { HrRequest } from '../shared/model/request.js';

/**
 * View → DTO. Mọi `Date` thành chuỗi ISO (null giữ null); `LocalDate` đã là chuỗi nên giữ nguyên.
 * Mỗi hàm khai kiểu trả về là DTO của contract: View đổi hình dạng thì file này không biên dịch được.
 */
const iso = (d: Date): string => d.toISOString();
const isoOrNull = (d: Date | null): string | null => (d === null ? null : iso(d));

function requestDto(r: HrRequest): HrRequestDto {
  return {
    ...r,
    decidedAt: isoOrNull(r.decidedAt),
    submitDeadline: isoOrNull(r.submitDeadline),
    createdAt: iso(r.createdAt),
  };
}

function punchesDto(p: ApprovalPunches): ApprovalPunchesDto {
  return {
    inMorning: isoOrNull(p.inMorning),
    outMorning: isoOrNull(p.outMorning),
    inAfternoon: isoOrNull(p.inAfternoon),
    outAfternoon: isoOrNull(p.outAfternoon),
  };
}

function checkInDto(v: CheckInView): CheckInViewDto {
  const { state } = v;
  switch (state.kind) {
    case 'notOpen':
      return { ...v, state: { kind: 'notOpen', opensAt: iso(state.opensAt) } };
    case 'open':
      return { ...v, state };
    case 'expired':
      return { ...v, state: { kind: 'expired', inAt: isoOrNull(state.inAt), outAt: isoOrNull(state.outAt) } };
    case 'done':
      return { ...v, state: { ...state, inAt: iso(state.inAt), outAt: isoOrNull(state.outAt) } };
  }
}

/** Bản nháp logwork build tường minh: không đưa người, ngày, token, `requestId` ra JSON. */
export const logworkDraftDto = ({ draftId, createdAt, category, content, links }: LogworkDraft): LogworkDraftDto => ({
  draftId,
  createdAt: iso(createdAt),
  category,
  content,
  links,
});

/** Dòng logwork build tường minh: màn đã có người và ngày, không đưa `personnelId`, `workDate` của từng dòng ra JSON. */
export const logworkEntryDto = ({ lineId, addedAt, category, content, links }: LogworkEntry): LogworkEntryDto => ({
  lineId,
  addedAt: iso(addedAt),
  category,
  content,
  links,
});

function logworkEditorDto(e: LogworkEditor): LogworkEditorDto {
  return { required: e.required, categories: e.categories, entries: e.entries.map(logworkEntryDto) };
}

function checkOutDto(v: CheckOutView): CheckOutViewDto {
  const { state } = v;
  const base = { ...v, logworkEditor: v.logworkEditor === null ? null : logworkEditorDto(v.logworkEditor) };
  switch (state.kind) {
    case 'notOpen':
      return { ...base, state: { kind: 'notOpen', opensAt: iso(state.opensAt) } };
    case 'open':
      return { ...base, state };
    case 'early':
      return { ...base, state: { kind: 'early', endsAt: iso(state.endsAt) } };
    case 'expired':
      return { ...base, state: { kind: 'expired', outAt: isoOrNull(state.outAt) } };
    case 'done':
      return { ...base, state: { kind: 'done', outAt: iso(state.outAt), note: state.note } };
  }
}

function approvalDto(v: ApprovalView): ApprovalViewDto {
  const { state } = v;
  // `requester` build tường minh: handler có thể đưa nguyên `Employee` vào (email...), không được lộ ra JSON.
  const { personnelId, fullName, unit } = v.requester;
  const base = {
    request: requestDto(v.request),
    requester: { personnelId, fullName, unit: unit?.name ?? null },
    punches: v.punches === null ? null : punchesDto(v.punches),
  };
  switch (state.kind) {
    case 'pending':
      return { ...base, state: { ...state, heldBy: state.heldBy && { name: state.heldBy.name, at: iso(state.heldBy.at) } } };
    case 'forbidden':
      return { ...base, state };
    case 'decided':
      return { ...base, state: { ...state, decidedAt: iso(state.decidedAt) } };
  }
}

export function toDto(view: View): ViewDto {
  switch (view.kind) {
    case 'checkIn':
      return { kind: 'checkIn', view: checkInDto(view.view) };
    case 'checkOut':
      return { kind: 'checkOut', view: checkOutDto(view.view) };
    case 'approval':
      return { kind: 'approval', view: approvalDto(view.view) };
    case 'exportReady':
    case 'notice':
      return view;
    default:
      return assertNever(view);
  }
}

export function toActionDto(r: ActionResult): ActionResultDto {
  return r.kind === 'view' ? { kind: 'view', view: toDto(r.view) } : r;
}

/** Thêm một `kind` vào `View` mà quên xử lý ở `toDto` thì dòng này không biên dịch được. */
function assertNever(x: never): never {
  throw new Error(`View không hỗ trợ: ${JSON.stringify(x)}`);
}
