// Công cụ chung của test UAT: giả lập phía người dùng site (màn hình người nhận thấy, bấm nút) trên `createHarness`.
// Mọi lượt bấm đi qua `routeAction`, mọi lượt xuất công qua `exportMonth`: handler, domain, báo cáo, exporter thật.
import type { LogworkMonthDto, LogworkPersonDto } from '@hr-portal/contract';
import ExcelJS from 'exceljs';
import { createApi } from '../../src/api/app.js';
import { exportMonth } from '../../src/bot/commands/export.js';
import { routeAction } from '../../src/bot/router.js';
import { vn } from '../../src/bot/testing/fixtures.js';
import { expectView } from '../../src/bot/testing/views.js';
import type { ActionResult, View } from '../../src/bot/view.js';
import { viewOfIntent, type ViewIntent } from '../../src/bot/views.js';
import { detailColumns, SUMMARY_COLUMNS } from '../../src/export/columns.js';
import type { Harness } from '../../src/jobs/testing/harness.js';
import { recordIdOf, type ShiftName } from '../../src/shared/model/attendance.js';
import type { Employee } from '../../src/shared/model/employee.js';
import { targetLabel, type CardIntent } from '../../src/shared/ports/card-sender.js';
import type { ReportDocument } from '../../src/shared/ports/reports.js';
import { localDateOf, parseLocalDate, type LocalDate } from '../../src/shared/time.js';
import { sessionCookie } from '../../src/site/testing.js';

/** Giờ vào ca, hết ca ứng với từng thẻ chấm công (theo `SHIFTS` của fixture). Thông báo Check-out gửi sau giờ này 5 phút. */
const SHIFT_EDGE_AT: Record<'CHECK_IN' | 'CHECK_OUT', Record<ShiftName, string>> = {
  CHECK_IN: { MORNING: '08:00', AFTERNOON: '13:30' },
  CHECK_OUT: { MORNING: '12:00', AFTERNOON: '17:30' },
};

/** Dự án logwork Admin thêm sẵn trong các UAT logwork (#67). */
export const PROJECTS = ['HR Portal', 'Internal'];
/** Dự án `PROJECTS` trong ô chọn của form logwork: chưa có mô tả. */
export const PROJECT_OPTIONS = PROJECTS.map((name) => ({ name, description: null }));

/** Các ô của một dòng logwork trên form Check-out. */
export interface LogworkLineInput {
  project: string;
  content: string;
  /** Mỗi link một dòng, như ô Links của form. */
  links?: string;
  /** Ô Details (Chi tiết dòng logwork). Không có khóa này là form cũ, chưa biết Chi tiết. */
  detail?: string;
  /** Khóa khác form cũ có thể gửi (như `status`). */
  [extra: string]: string | undefined;
}

const hasView = (i: CardIntent): i is ViewIntent =>
  i.kind === 'CHECK_IN' || i.kind === 'CHECK_OUT' || i.kind === 'APPROVAL';

export class SiteSim {
  constructor(readonly h: Harness) {}

  /** Đặt `FakeClock` về `date time` giờ VN. */
  at(date: string, time: string): void {
    this.h.clock.set(vn(date, time));
  }

  /** Màn người nhận thấy khi mở trang của `intent` vào giờ hiện tại của clock (`viewOfIntent`). */
  viewFor(personnelId: string | null, intent: ViewIntent): Promise<View> {
    return viewOfIntent(this.h.botDeps, personnelId, intent, this.h.clock.now());
  }

  /**
   * Màn chấm công người nhận thấy lúc vào ca, hết ca (08:00, 12:00, 13:30, 17:30). Clock được đặt về giờ đó.
   */
  async punchView(
    personnelId: string,
    date: string,
    card: 'CHECK_IN' | 'CHECK_OUT',
    shift: ShiftName,
  ): Promise<View> {
    this.at(date, SHIFT_EDGE_AT[card][shift]);
    const workDate = parseLocalDate(date);
    const intent: ViewIntent =
      card === 'CHECK_IN' ? { kind: 'CHECK_IN', workDate, shift } : { kind: 'CHECK_OUT', workDate, shift };
    return this.viewFor(personnelId, intent);
  }

  /** Gửi một lượt bấm tới `routeAction` với người bấm đọc từ `HR_Employees` hiện tại. */
  async press(personnelId: string, verb: string, data: Record<string, unknown>): Promise<ActionResult> {
    return routeAction({ ...this.h.botDeps, logworkDrafts: this.h.siteDeps.logworkDrafts }, { actor: await this.actor(personnelId), verb, data });
  }

  /** Bấm rồi lấy view mới; ném lỗi nếu handler chỉ trả message. */
  async pressView(personnelId: string, verb: string, data: Record<string, unknown>): Promise<View> {
    return viewIn(await this.press(personnelId, verb, data));
  }

  /**
   * Bấm nút chấm công trên màn Check-in hoặc Check-out `shown`, với `data` như site đặt vào nút từ chính màn đó.
   */
  async pressPunch(personnelId: string, shown: View): Promise<View> {
    if (shown.kind !== 'checkIn' && shown.kind !== 'checkOut') throw new Error(`Màn ${shown.kind} không có nút chấm công`);
    const v = shown.view;
    return this.pressView(personnelId, 'punch', {
      personnelId: v.personnelId,
      workDate: v.workDate,
      card: shown.kind === 'checkIn' ? 'CHECK_IN' : 'CHECK_OUT',
      shift: v.shift,
      choice: 'confirm',
    });
  }

  /** Gửi lý do muộn từ màn Check-in `shown`, với `data` như site đặt vào nút từ chính màn đó. */
  async pressLateReason(personnelId: string, shown: View, reason: string): Promise<View> {
    if (shown.kind !== 'checkIn') throw new Error(`Màn ${shown.kind} không có ô lý do muộn`);
    const v = shown.view;
    return this.pressView(personnelId, 'lateReason', { personnelId: v.personnelId, workDate: v.workDate, shift: v.shift, reason });
  }

  /** Thêm một dòng logwork từ màn Check-out `shown`, với `data` như site đặt vào form từ chính màn đó. */
  async pressAddLogwork(personnelId: string, shown: View, line: LogworkLineInput): Promise<ActionResult> {
    const v = checkOutOf(shown);
    return this.press(personnelId, 'addLogwork', { personnelId: v.personnelId, workDate: v.workDate, ...line });
  }

  /** Sửa dòng `lineId` từ màn Check-out `shown`. */
  async pressEditLogwork(personnelId: string, shown: View, lineId: string, line: LogworkLineInput): Promise<ActionResult> {
    const v = checkOutOf(shown);
    return this.press(personnelId, 'editLogwork', { personnelId: v.personnelId, workDate: v.workDate, lineId, ...line });
  }

  /** Xóa dòng `lineId` từ màn Check-out `shown`. */
  async pressDeleteLogwork(personnelId: string, shown: View, lineId: string): Promise<ActionResult> {
    const v = checkOutOf(shown);
    return this.press(personnelId, 'deleteLogwork', { personnelId: v.personnelId, workDate: v.workDate, lineId });
  }

  /**
   * Trang Logwork tháng `month` (`YYYY-MM`) của người đó vào giờ hiện tại của clock: `GET /api/logwork/:month` qua API thật.
   * Mặc định chính người đó xem; `viewer` là người khác xem qua `?person=`.
   */
  async logworkPage(personnelId: string, month: string, viewer = personnelId): Promise<LogworkMonthDto> {
    const deps = this.h.siteDeps;
    const cookie = await sessionCookie(deps, (await this.actor(viewer)).email);
    const query = viewer === personnelId ? '' : `?person=${personnelId}`;
    const res = await createApi(deps).request(`/api/logwork/${month}${query}`, { headers: { Cookie: cookie } });
    if (res.status !== 200) throw new Error(`GET /api/logwork/${month}: ${res.status} ${await res.text()}`);
    return (await res.json()) as LogworkMonthDto;
  }

  /** Bộ chọn người của trang Logwork người đó thấy: `GET /api/logwork-people` qua API thật, chỉ lấy mã. */
  async logworkPeople(personnelId: string): Promise<string[]> {
    const deps = this.h.siteDeps;
    const cookie = await sessionCookie(deps, (await this.actor(personnelId)).email);
    const res = await createApi(deps).request('/api/logwork-people', { headers: { Cookie: cookie } });
    if (res.status !== 200) throw new Error(`GET /api/logwork-people: ${res.status} ${await res.text()}`);
    return ((await res.json()) as LogworkPersonDto[]).map((p) => p.personnelId);
  }

  /** Thêm một dòng logwork cho ngày `date` trên trang Logwork, với `data` như trang đặt vào form của ngày đó. */
  async addLogworkOn(personnelId: string, date: string, line: LogworkLineInput): Promise<ActionResult> {
    return this.press(personnelId, 'addLogwork', { personnelId, workDate: date, ...line });
  }

  /** Sửa dòng `lineId` của ngày `date` trên trang Logwork. */
  async editLogworkOn(personnelId: string, date: string, lineId: string, line: LogworkLineInput): Promise<ActionResult> {
    return this.press(personnelId, 'editLogwork', { personnelId, workDate: date, lineId, ...line });
  }

  /** Xóa dòng `lineId` của ngày `date` trên trang Logwork. */
  async deleteLogworkOn(personnelId: string, date: string, lineId: string): Promise<ActionResult> {
    return this.press(personnelId, 'deleteLogwork', { personnelId, workDate: date, lineId });
  }

  /**
   * Duyệt hoặc từ chối đơn `requestId`; `from` là màn người duyệt đang bấm (màn duyệt hay báo cáo).
   * Gửi kèm phiên bản đơn hiện tại, như màn vừa mở.
   */
  async pressDecision(
    personnelId: string,
    requestId: string,
    decision: 'approve' | 'reject',
    opts: { from?: 'approval' | 'report'; note?: string } = {},
  ): Promise<ActionResult> {
    const version = String((await this.h.repos.requests.get(requestId))?.version ?? 0);
    return this.press(personnelId, 'decide', { requestId, decision, from: opts.from ?? 'approval', note: opts.note ?? '', version });
  }

  /** Người bấm, đọc từ `HR_Employees` hiện tại (qua cache của harness). */
  private async actor(personnelId: string): Promise<Employee> {
    const employees = await this.h.botDeps.employees.list();
    const actor = employees.find((e) => e.personnelId === personnelId);
    if (actor === undefined) throw new Error(`Không có nhân viên ${personnelId}`);
    return actor;
  }

  /**
   * Nhân viên bấm màn chấm công nhận lúc đầu khung, vào lúc `time`.
   */
  async punch(
    personnelId: string,
    date: string,
    card: 'CHECK_IN' | 'CHECK_OUT',
    shift: ShiftName,
    time: string,
  ): Promise<View> {
    const sent = await this.punchView(personnelId, date, card, shift);
    this.at(date, time);
    return this.pressPunch(personnelId, sent);
  }

  /** Cả 4 mốc của một ngày, nhân viên tự bấm. */
  async fullDay(
    personnelId: string,
    date: string,
    times: { inMorning: string; outMorning: string; inAfternoon: string; outAfternoon: string },
  ): Promise<void> {
    await this.punch(personnelId, date, 'CHECK_IN', 'MORNING', times.inMorning);
    await this.punch(personnelId, date, 'CHECK_OUT', 'MORNING', times.outMorning);
    await this.punch(personnelId, date, 'CHECK_IN', 'AFTERNOON', times.inAfternoon);
    await this.punch(personnelId, date, 'CHECK_OUT', 'AFTERNOON', times.outAfternoon);
  }

  /** Admin bấm xuất công tháng `monthText` (`''` là tháng hiện tại, còn lại `MM/YYYY`). */
  async exportMonth(personnelId: string, monthText: string): Promise<ActionResult> {
    return exportMonth(this.h.botDeps, await this.actor(personnelId), monthText);
  }

  record(personnelId: string, date: string) {
    return this.h.repos.attendance.get(recordIdOf(parseLocalDate(date), personnelId));
  }

  /**
   * Thông báo jobs đã thật sự gửi cho `personnelId` (`recorder.sent`) mà intent khớp `match`, dựng lại view ở giờ hiện tại
   * như người nhận đang thấy khi mở link. Không đổi clock.
   */
  async sentView(personnelId: string, match: (i: CardIntent) => boolean): Promise<View> {
    const sent = this.h.recorder.sent.filter(
      (s) => s.target.kind === 'person' && s.target.personnelId === personnelId && match(s.intent),
    );
    if (sent.length !== 1) throw new Error(`${personnelId} có ${sent.length} thông báo khớp điều kiện, cần đúng 1`);
    const intent = sent[0]!.intent;
    if (!hasView(intent)) throw new Error(`Thông báo ${intent.kind} không có view`);
    return this.viewFor(personnelId, intent);
  }

  /**
   * Nhân viên bấm màn chấm công của thông báo jobs đã gửi hôm nay, vào giờ hiện tại của clock.
   */
  async pressSent(personnelId: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName): Promise<View> {
    const today = localDateOf(this.h.clock.now());
    const sent = await this.sentView(
      personnelId,
      (i) => (i.kind === 'CHECK_IN' || i.kind === 'CHECK_OUT') && i.kind === card && i.shift === shift && i.workDate === today,
    );
    return this.pressPunch(personnelId, sent);
  }

  /** Màn duyệt (`APPROVAL`) bot đã gửi vào Nhóm Admin, dựng lại như Admin `approver` thấy khi mở thẻ. */
  async approvalViewFor(approver: string, requestId: string): Promise<View> {
    const sent = this.h.recorder.sent.find(
      (s) => s.target.kind === 'adminChat' && s.intent.kind === 'APPROVAL' && s.intent.requestId === requestId,
    );
    if (!sent || !hasView(sent.intent)) throw new Error(`Chưa gửi thông báo duyệt ${requestId} vào Nhóm Admin`);
    return this.viewFor(approver, sent.intent);
  }
}

/** View trong `ActionResult`; ném lỗi nếu handler chỉ trả message. */
export function viewIn(res: ActionResult): View {
  if (res.kind !== 'view') throw new Error(`Bot trả message: ${res.text}`);
  return res.view;
}

export function messageIn(res: ActionResult): string {
  if (res.kind !== 'message') throw new Error('Bot trả view, không phải message');
  return res.text;
}

/** Màn Check-in của `v`; ném lỗi nếu là màn khác. */
export const checkInOf = (v: View | ActionResult) => expectView(v, 'checkIn').view;

/** Màn Check-out của `v`; ném lỗi nếu là màn khác. */
export const checkOutOf = (v: View | ActionResult) => expectView(v, 'checkOut').view;

export const d = (s: string): LocalDate => parseLocalDate(s);

/**
 * Thông báo báo cáo jobs đã gửi: kỳ, vai, người nhận (`personnelId` hoặc email) và giờ gửi. Jobs chỉ gửi link
 * (vai Admin, tới Admin và owner); nội dung báo cáo dựng bằng `loadReport` như trang trên site.
 */
export function reportsSent(h: Harness, period: 'DAILY' | 'WEEKLY', role: 'Admin' | 'Head' | 'CEO') {
  return h.recorder.sent.flatMap((s) =>
    s.intent.kind === 'REPORT' && s.intent.period === period && s.intent.audience.role === role
      ? [
          {
            at: s.at,
            workDate: s.intent.workDate,
            to: targetLabel(s.target),
            audience: s.intent.audience,
          },
        ]
      : [],
  );
}

export function sectionOf(doc: ReportDocument, heading: string) {
  const s = doc.sections.find((x) => x.heading === heading);
  if (!s) throw new Error(`Báo cáo "${doc.title}" không có mục ${heading}; có: ${doc.sections.map((x) => x.heading).join(', ')}`);
  return s;
}

/** Dòng của mục dạng danh sách. */
export function listOf(doc: ReportDocument, heading: string): string[] {
  const s = sectionOf(doc, heading);
  if (s.kind !== 'list') throw new Error(`Mục ${heading} không phải danh sách`);
  return s.items.map((i) => i.text);
}

/** Giá trị của mục dạng chỉ số, theo nhãn. */
export function metricsOf(doc: ReportDocument, heading: string): Record<string, string> {
  const s = sectionOf(doc, heading);
  if (s.kind !== 'metrics') throw new Error(`Mục ${heading} không phải chỉ số`);
  return Object.fromEntries(s.items.map((i) => [i.label, i.value]));
}

/** Các hàng của mục dạng xếp hạng: nhãn, số hiển thị và ghi chú. */
export function rankingOf(doc: ReportDocument, heading: string) {
  const s = sectionOf(doc, heading);
  if (s.kind !== 'ranking') throw new Error(`Mục ${heading} không phải xếp hạng`);
  return s.rows;
}

/** Toàn bộ chữ của báo cáo (tiêu đề, mục, dòng, ô bảng, chart). */
export function textOf(doc: ReportDocument): string {
  return [
    doc.title,
    ...doc.sections.flatMap((s) => {
      switch (s.kind) {
        case 'metrics':
          return [s.heading, ...s.items.flatMap((i) => [i.label, i.value])];
        case 'list':
          return [s.heading, ...s.items.map((i) => i.text)];
        case 'table':
          return [s.heading, ...s.columns, ...s.rows.flat()];
        case 'breakdown':
          return [s.heading, s.summary, s.openLabel, ...s.parts.map((p) => p.label), ...s.rows.map((r) => r.label)];
        case 'ranking':
          return [s.heading, s.summary, ...s.rows.flatMap((r) => [r.label, r.display, r.note ?? ''])];
        case 'matrix':
          return [
            s.heading,
            s.summary,
            ...s.columns.flatMap((c) => [c.group, c.label]),
            ...s.rows.flatMap((r) => [r.label, ...r.cells.flatMap((c) => (c === null ? [] : [c.code, c.title]))]),
            ...s.legend.flatMap((l) => [l.code, l.label]),
          ];
      }
    }),
  ].join('\n');
}

/** Tên 3 sheet theo design mục 12. */
export const SHEETS = ['Attendance_Summary', 'Monthly_Detail', 'Adjustment_Log'] as const;

export async function readWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  return workbook;
}

function sheet(workbook: ExcelJS.Workbook, name: (typeof SHEETS)[number]): ExcelJS.Worksheet {
  const s = workbook.getWorksheet(name);
  if (!s) throw new Error(`File thiếu sheet ${name}`);
  return s;
}

/** Hàng có cột 1 bằng `personnelId` (hàng 1 là tiêu đề). */
function rowOf(s: ExcelJS.Worksheet, personnelId: string): ExcelJS.Row {
  for (let r = 2; r <= s.rowCount; r++) {
    if (s.getRow(r).getCell(1).value === personnelId) return s.getRow(r);
  }
  throw new Error(`Sheet ${s.name} không có dòng của ${personnelId}`);
}

/**
 * Dòng `Tong_Hop_Cong` của một người, khóa theo `key` của cột. Vị trí và tên cột lấy từ `columns.ts`
 * (chờ E5 chốt), còn giá trị mong đợi do test tự tính theo design.
 */
export function summaryOf(workbook: ExcelJS.Workbook, personnelId: string): Record<string, unknown> {
  const row = rowOf(sheet(workbook, 'Attendance_Summary'), personnelId);
  return Object.fromEntries(SUMMARY_COLUMNS.map((c, i) => [c.key, row.getCell(i + 1).value]));
}

/** Ô `Monthly_Detail` của một người theo khóa `DD-S`/`DD-C`; ô trống là `null`. */
export function detailOf(workbook: ExcelJS.Workbook, personnelId: string, daysInMonth: number): Record<string, string | null> {
  const row = rowOf(sheet(workbook, 'Monthly_Detail'), personnelId);
  const text = (v: ExcelJS.CellValue): string | null => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));
  return Object.fromEntries(
    detailColumns(daysInMonth)
      .slice(3)
      .map((c, i) => [c.key, text(row.getCell(i + 4).value)]),
  );
}
