import { createHash } from 'node:crypto';
import type {
  LateReminderContactDto,
  LateReminderMonthDto,
  LateReminderPreviewDto,
  LateReminderSendDto,
  LateReminderSendRequestDto,
} from '@hr-portal/contract';
import { firstDayOf, lastDayOf } from '../jobs/schedule.js';
import type { MonthRef } from '../jobs/types.js';
import { latePeople, type LatePerson } from '../late-reminder/late-people.js';
import { renderLateReminderMail } from '../late-reminder/mail.js';
import { nextWorkingDay } from '../shared/calendar.js';
import { formatDate } from '../shared/format.js';
import type { Employee } from '../shared/model/employee.js';
import type { LateReminderSend } from '../shared/model/late-reminder.js';
import { sameUnit } from '../shared/model/unit.js';
import type { ShiftConfig } from '../shared/ports/attendance-rules.js';
import { localDateOf } from '../shared/time.js';
import type { SiteDeps } from '../site/deps.js';

const NO_EMPLOYEE = 'Employee not found.';
const NOT_REMINDED = 'Late reminders only go to active employees who must check in.';
const NOT_SET_UP = 'Sending is not set up yet, so nothing was sent.';

const hasEmail = ({ email }: Employee) => email.trim() !== '';

/**
 * Người được CC Mail nhắc đi muộn: Head `Active` có email của Unit hiện tại. Head của chính Unit đó và người không có Unit
 * thì không có.
 */
function ccOf(person: Employee, employees: Employee[]): Employee[] {
  if (person.unit === null || person.role === 'Head') return [];
  return employees.filter((e) => e.active && hasEmail(e) && e.role === 'Head' && sameUnit(e.unit, person.unit));
}

const contactOf = ({ fullName, email }: Employee): LateReminderContactDto => ({ fullName, email });

/** `YYYY-MM`. */
const monthKey = (month: MonthRef) => firstDayOf(month).slice(0, 7);

/**
 * Phiên bản nội dung mail HR đã xem: các dòng, người nhận, CC và giờ bắt đầu ca trong mục Lưu ý. Không lấy từ HTML, vì
 * `(tính đến ...)` và hạn phản hồi đổi theo ngày gửi mà số liệu không đổi.
 */
function versionOf({ employee, lines }: LatePerson, cc: Employee[], { morning, afternoon }: ShiftConfig): string {
  const content = [contactOf(employee), cc.map(contactOf), morning.start, afternoon.start, lines];
  return createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

const sendDto = ({ id, at, result }: LateReminderSend): LateReminderSendDto => ({ id, at: at.toISOString(), result });

/** Dữ liệu chung của trang và bản xem trước. */
async function loadMonth(deps: SiteDeps, month: MonthRef) {
  const [people, employees, sends] = await Promise.all([
    latePeople(deps, firstDayOf(month), lastDayOf(month)),
    deps.employees.list(),
    deps.lateReminderSends.latest(monthKey(month)),
  ]);
  /** Lượt gửi mới nhất trong tháng của một người. */
  const lastSendOf = (personnelId: string): LateReminderSendDto | null => {
    const last = sends.get(personnelId);
    return last === undefined ? null : sendDto(last);
  };
  return { people, employees, lastSendOf };
}

/** Trang Late reminders của tháng `month`. */
export async function lateReminderMonth(deps: SiteDeps, month: MonthRef): Promise<LateReminderMonthDto> {
  const { people, employees, lastSendOf } = await loadMonth(deps, month);
  return {
    month: monthKey(month),
    onTimeWindowMinutes: deps.config.shifts.onTimeWindowMinutes,
    sendingEnabled: deps.lateReminderMail !== null,
    people: people.map((person) => {
      const { employee, lines } = person;
      const cc = ccOf(employee, employees);
      return {
        personnelId: employee.personnelId,
        fullName: employee.fullName,
        unit: employee.unit?.name ?? null,
        email: employee.email,
        cc: cc.map(contactOf),
        graceWaiting: lines.some((l) => l.grace === 'PENDING'),
        lines: lines.map((l) => ({ ...l, checkIn: l.checkIn.toISOString() })),
        version: versionOf(person, cc, deps.config.shifts),
        lastSend: lastSendOf(employee.personnelId),
      };
    }),
  };
}

/** Mail nhắc đi muộn tháng `month` của `personnelId` nếu gửi hôm nay, hoặc lý do người đó không có mail. */
export async function lateReminderPreview(
  deps: SiteDeps,
  month: MonthRef,
  personnelId: string,
): Promise<{ kind: 'ok'; value: LateReminderPreviewDto } | { kind: 'none'; reason: string }> {
  const { shifts } = deps.config;
  const monthLabel = formatDate(firstDayOf(month)).slice(3);
  const { people, employees, lastSendOf } = await loadMonth(deps, month);

  const employee = employees.find((e) => e.personnelId === personnelId);
  if (employee === undefined) return { kind: 'none', reason: NO_EMPLOYEE };
  if (!employee.active || !employee.attendanceRequired) return { kind: 'none', reason: NOT_REMINDED };
  const person = people.find((p) => p.employee.personnelId === personnelId);
  if (person === undefined) {
    return { kind: 'none', reason: `${employee.fullName} has no shift more than ${shifts.onTimeWindowMinutes} minutes late in ${monthLabel}.` };
  }
  if (!hasEmail(employee)) return { kind: 'none', reason: `${employee.fullName} has no email address.` };

  const today = localDateOf(deps.clock.now());
  const mail = renderLateReminderMail({
    fullName: employee.fullName,
    month: monthLabel,
    asOf: today <= lastDayOf(month) ? today : null,
    lines: person.lines,
    shifts,
    replyBy: await nextWorkingDay(deps, today),
  });
  const cc = ccOf(employee, employees);
  return {
    kind: 'ok',
    value: {
      to: contactOf(employee),
      cc: cc.map(contactOf),
      ...mail,
      version: versionOf(person, cc, shifts),
      lastSend: lastSendOf(personnelId),
    },
  };
}

/** `conflict`: trang HR đang mở không còn đúng, phải tải lại và xem lại; `none`: người đó không có mail. Cả hai đều chưa gửi gì. */
export type LateReminderSendOutcome = { kind: 'ok'; value: LateReminderSendDto } | { kind: 'none' | 'conflict'; reason: string };

/**
 * `sentBy` (PersonnelID) gửi Mail nhắc đi muộn tháng `month` cho một người. Dựng lại mail từ số liệu hiện tại rồi so với bản
 * HR đã xem; lưu lượt gửi trước khi gọi flow, gọi đúng một lần, không tự thử lại.
 */
export async function sendLateReminder(
  deps: SiteDeps,
  month: MonthRef,
  personnelId: string,
  seen: LateReminderSendRequestDto,
  sentBy: string,
): Promise<LateReminderSendOutcome> {
  if (deps.lateReminderMail === null) return { kind: 'conflict', reason: NOT_SET_UP };
  const preview = await lateReminderPreview(deps, month, personnelId);
  if (preview.kind === 'none') return preview;
  const { to, cc, subject, html, version } = preview.value;
  if (version !== seen.version) {
    return {
      kind: 'conflict',
      reason: `The data of ${to.fullName} changed after you opened this page, so nothing was sent. Review the mail again.`,
    };
  }

  const message = { to: to.email, cc: cc.map((c) => c.email), subject, html };
  const attempt = await deps.lateReminderSends.start({ personnelId, month: monthKey(month), message, sentBy }, seen.lastSendId);
  if ('refused' in attempt) {
    const reason =
      attempt.refused === 'sending'
        ? `A mail to ${to.fullName} is being sent right now, so nothing was sent again.`
        : `Someone already pressed Send for ${to.fullName} after you opened this page, so nothing was sent again. Check the last result first.`;
    return { kind: 'conflict', reason };
  }

  const { started } = attempt;
  const answer = await deps.lateReminderMail.send(message);
  if (answer.result !== 'SENT') {
    deps.logger.error('Gửi Mail nhắc đi muộn không thành công', {
      personnelId,
      month: monthKey(month),
      sendId: started.id,
      result: answer.result,
      error: answer.error,
    });
  }
  await deps.lateReminderSends.finish(started.id, answer.result);
  return { kind: 'ok', value: sendDto({ ...started, result: answer.result }) };
}
