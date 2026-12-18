import { z } from 'zod';
import type { PunchSlot, ShiftName } from '../shared/model/attendance.js';
import { parseLocalDate, parseLocalTime, type LocalDate, type LocalTime } from '../shared/time.js';

export type { PunchSlot };

export type ActionData =
  | {
      verb: 'punch';
      personnelId: string;
      workDate: LocalDate;
      card: 'CHECK_IN' | 'CHECK_OUT';
      shift: ShiftName;
      choice: 'confirm';
      /** Ghi chú mốc của Out trước giờ hết ca (ADR 0009), đã bỏ khoảng trắng hai đầu; `null` khi bỏ trống. */
      note?: string | null;
      /** Dòng logwork đang gõ ở form Check-out, lưu trước mốc Out; cùng nghĩa với `addLogwork`. Thiếu hết thì không có dòng. */
      project?: string;
      content?: string;
      links?: string[];
      detail?: string;
    }
  | {
      verb: 'lateReason';
      personnelId: string;
      workDate: LocalDate;
      shift: ShiftName;
      /** Lý do xin ân hạn; khi In muộn không được ân hạn thì trường này là Ghi chú mốc của In (ADR 0009). */
      reason: string;
    }
  | {
      verb: 'addLogwork';
      personnelId: string;
      workDate: LocalDate;
      project: string;
      content: string;
      links: string[];
      /** Chi tiết dòng logwork, chưa cắt khoảng trắng; không có thì dòng không có Chi tiết. */
      detail?: string;
    }
  | {
      verb: 'editLogwork';
      personnelId: string;
      workDate: LocalDate;
      lineId: string;
      project: string;
      content: string;
      links: string[];
      /** Chi tiết dòng logwork, chưa cắt khoảng trắng. Không có khóa này (tab web cũ) thì giữ Chi tiết đang lưu; `""` thì xóa. */
      detail?: string;
    }
  | { verb: 'deleteLogwork'; personnelId: string; workDate: LocalDate; lineId: string }
  /** Chủ xác nhận một bản nháp logwork thành dòng của hôm nay (ADR 0011). */
  | { verb: 'confirmDraft'; personnelId: string; draftId: string }
  /** Chủ xác nhận mọi bản nháp logwork thành dòng của hôm nay, cả hoặc không (ADR 0011). */
  | { verb: 'confirmDrafts'; personnelId: string }
  | {
      verb: 'editDraft';
      personnelId: string;
      draftId: string;
      project: string;
      content: string;
      links: string[];
      /** Chi tiết của bản nháp, chưa cắt khoảng trắng. Không có khóa này (tab web cũ) thì giữ Chi tiết đang lưu; `""` thì xóa. */
      detail?: string;
    }
  | { verb: 'discardDraft'; personnelId: string; draftId: string }
  | {
      verb: 'decide';
      requestId: string;
      decision: 'approve' | 'pending' | 'reject';
      note: string;
      from: 'approval' | 'report';
      /** Phiên bản đơn người bấm đã thấy (`HrRequest.version`). */
      version: number;
    }
  | {
      verb: 'decideAbsence';
      requestId: string;
      /** `Ro`: vắng không phép. `pending`: giữ ca vắng mở. */
      decision: 'P' | 'KL' | 'Ro' | 'pending';
      /** Chỉ ca sáng: quyết định phủ cả ca chiều. */
      fullDay: boolean;
      /** Ô "Vi phạm nội quy về thời gian", chỉ áp cho P và KL. */
      ruleBreach: boolean;
      version: number;
    }
  | { verb: 'reopen'; requestId: string; reason: string; version: number }
  | {
      verb: 'proxy';
      mode: 'one' | 'all';
      personnelId: string | null;
      slot: PunchSlot;
      workDate: LocalDate;
      time: LocalTime;
      reason: string;
    }
  /** Xóa mốc: gỡ một mốc do chấm hộ ghi, slot trống lại. */
  | { verb: 'removePunch'; personnelId: string; slot: PunchSlot; workDate: LocalDate; reason: string };

export type ActionVerb = ActionData['verb'];

/** Verb của OT, báo trước đi muộn, giải trình và Kiểm tra lại logwork ClickUp, đã gỡ khỏi hệ thống: thẻ hoặc trang cũ gửi lên thì báo không hỗ trợ. */
export const REMOVED_VERBS: ReadonlySet<string> = new Set(['otPunch', 'otRequest', 'lateNotice', 'explain', 'recheckLogwork']);
export const REMOVED_VERB_MESSAGE = 'This action is no longer supported.';

function parsed<T>(parse: (s: string) => T) {
  return z.string().transform((s, ctx) => {
    try {
      return parse(s);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'sai định dạng' });
      return z.NEVER;
    }
  });
}

const localDate = parsed(parseLocalDate);
const localTime = parsed(parseLocalTime);
const punchSlot = z.enum(['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon']);
const shift = z.enum(['MORNING', 'AFTERNOON']);
const id = z.string().min(1);
/** Ô nhập bỏ trống thì form trên site có thể không gửi khóa đó. */
const input = z.string().default('');
const version = z.string().regex(/^\d+$/).transform(Number);
const flag = z.enum(['true', 'false']).default('false').transform((s) => s === 'true');
/** Link của dòng logwork: mỗi link một dòng, bỏ dòng trống. Lõi ghi logwork (`writeLogwork`) kiểm tra `http(s)` và nội dung. */
const logworkLinks = input.transform((s) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== ''),
);
/** Chi tiết dòng logwork: thiếu khóa khác chuỗi rỗng (sửa dòng thiếu khóa thì giữ Chi tiết), nên không có `default`. */
const logworkDetail = z.string().optional();
const optionalId = z.preprocess((v) => (v === '' || v === undefined ? null : v), id.nullable());

const schema = z.discriminatedUnion('verb', [
  z.object({
    verb: z.literal('punch'),
    personnelId: id,
    workDate: localDate,
    card: z.enum(['CHECK_IN', 'CHECK_OUT']),
    shift,
    choice: z.enum(['confirm']),
    note: input.transform((s) => s.trim() || null),
    category: input,
    content: input,
    links: logworkLinks,
    detail: logworkDetail,
  }),
  z.object({ verb: z.literal('lateReason'), personnelId: id, workDate: localDate, shift, reason: input }),
  z.object({
    verb: z.literal('addLogwork'),
    personnelId: id,
    workDate: localDate,
    category: id,
    content: input,
    links: logworkLinks,
    detail: logworkDetail,
  }),
  z.object({
    verb: z.literal('editLogwork'),
    personnelId: id,
    workDate: localDate,
    lineId: id,
    category: id,
    content: input,
    links: logworkLinks,
    detail: logworkDetail,
  }),
  z.object({ verb: z.literal('deleteLogwork'), personnelId: id, workDate: localDate, lineId: id }),
  z.object({ verb: z.literal('confirmDraft'), personnelId: id, draftId: id }),
  z.object({ verb: z.literal('confirmDrafts'), personnelId: id }),
  z.object({
    verb: z.literal('editDraft'),
    personnelId: id,
    draftId: id,
    category: id,
    content: input,
    links: logworkLinks,
    detail: logworkDetail,
  }),
  z.object({ verb: z.literal('discardDraft'), personnelId: id, draftId: id }),
  z.object({
    verb: z.literal('decide'),
    requestId: id,
    decision: z.enum(['approve', 'pending', 'reject']),
    note: input,
    from: z.enum(['approval', 'report']),
    version,
  }),
  z.object({
    verb: z.literal('decideAbsence'),
    requestId: id,
    decision: z.enum(['P', 'KL', 'Ro', 'pending']),
    fullDay: flag,
    ruleBreach: flag,
    version,
  }),
  z.object({ verb: z.literal('reopen'), requestId: id, reason: input, version }),
  z.object({
    verb: z.literal('proxy'),
    mode: z.enum(['one', 'all']),
    personnelId: optionalId,
    slot: punchSlot,
    workDate: localDate,
    time: localTime,
    reason: input,
  }),
  z.object({
    verb: z.literal('removePunch'),
    personnelId: id,
    slot: punchSlot,
    workDate: localDate,
    reason: input,
  }),
]);

/** Kiểu input của schema, rộng hơn `ActionRequestDto` của contract vì `default` và `preprocess`. Test kiểu buộc hai bên khớp. */
export type ActionDataInput = z.input<typeof schema>;

export function parseActionData(verb: string, data: unknown): ActionData | null {
  const base = typeof data === 'object' && data !== null ? data : {};
  const result = schema.safeParse({ ...base, verb });
  if (!result.success) return null;
  const a = result.data;
  if (!('category' in a)) return a;
  // Tạm thời (#299): JSON của site còn mang `category`, bên trong đã là `project`. Bỏ ở #301.
  const { category: project, ...rest } = a;
  return { ...rest, project };
}
