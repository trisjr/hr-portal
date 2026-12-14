import { describe, expect, test } from 'vitest';
import type { AttendanceRecord, ShiftName } from '../shared/model/attendance.js';
import { punchCardStateOf, type PunchCardState } from './punch-card.js';
import { emptyRecord } from './punches.js';
import { D, fixtureEmployees, vn } from './testing/fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';

const at = (t: string) => vn('2026-12-07', t);
const TNM001 = fixtureEmployees().find((e) => e.personnelId === 'TNM001')!;

/** Bản ghi ngày `D` của TNM001 với các mốc trong `patch`; `null` là chưa có bản ghi. */
const recordWith = (patch: Partial<AttendanceRecord> | null): AttendanceRecord | null =>
  patch === null ? null : { ...emptyRecord(TNM001, D), ...patch };

type Row = [name: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName, record: Partial<AttendanceRecord> | null, now: Date, expected: PunchCardState];

const open = (next: string): PunchCardState => ({ phase: { kind: 'open' }, earlyOutAt: null, nextWindowEdgeAt: at(next) });
/** Khung chưa mở: thẻ ghi giờ mở và đổi đúng lúc đó. */
const notOpen = (opens: string): PunchCardState => ({ phase: { kind: 'notOpen', opensAt: at(opens) }, earlyOutAt: null, nextWindowEdgeAt: at(opens) });
const done = (punch: string, earlyOut: string | null = null, inputClosesAt: string | null = null): PunchCardState => ({
  phase: { kind: 'done', at: at(punch), inputClosesAt: inputClosesAt === null ? null : at(inputClosesAt) },
  earlyOutAt: earlyOut === null ? null : at(earlyOut),
  nextWindowEdgeAt: null,
});
const expired = (earlyOut: string | null = null): PunchCardState => ({
  phase: { kind: 'expired' },
  earlyOutAt: earlyOut === null ? null : at(earlyOut),
  nextWindowEdgeAt: null,
});

// Khung (cấu hình test): In sáng [07:45, 12:00), Out sáng [12:00, 13:30), In chiều [13:15, 17:30), Out chiều [17:30, 23:59).
const rows: Row[] = [
  // Thẻ Check-in sáng chưa có In: trước khung là `notOpen` kèm giờ mở, đổi lúc khung mở.
  ['trước khung In: notOpen, mở và đổi lúc 07:45', 'CHECK_IN', 'MORNING', null, at('07:30'), notOpen('07:45')],
  ['1 giây trước giờ mở khung In: notOpen', 'CHECK_IN', 'MORNING', null, new Date(at('07:44').getTime() + 59_000), notOpen('07:45')],
  ['đúng giờ mở khung In: open, đổi lúc khung đóng', 'CHECK_IN', 'MORNING', null, at('07:45'), open('12:00')],
  ['trong khung In: open, đổi lúc khung đóng', 'CHECK_IN', 'MORNING', null, at('09:00'), open('12:00')],
  ['đúng giờ đóng khung In, chưa có In: expired', 'CHECK_IN', 'MORNING', null, at('12:00'), expired()],
  ['trước khung In chiều: notOpen, mở và đổi lúc 13:15', 'CHECK_IN', 'AFTERNOON', null, at('13:00'), notOpen('13:15')],

  // Thẻ Check-in đã có In: done ở mọi thời điểm, kể cả mốc chấm hộ ngoài khung.
  ['In trong khung: done', 'CHECK_IN', 'MORNING', { inMorning: at('08:05') }, at('09:00'), done('08:05', null, '12:00')],
  ['In chấm hộ trước giờ mở khung: done', 'CHECK_IN', 'MORNING', { inMorning: at('07:20') }, at('07:30'), done('07:20', null, '12:00')],
  ['In chấm hộ sau giờ đóng khung: done', 'CHECK_IN', 'MORNING', { inMorning: at('12:30') }, at('13:00'), done('12:30')],
  ['In có trước, xem sau giờ đóng khung: done', 'CHECK_IN', 'MORNING', { inMorning: at('08:05') }, at('12:30'), done('08:05')],

  // Out trên thẻ Check-in: chỉ Out trước giờ đóng khung In (chấm hộ về sớm).
  ['Out sớm chấm hộ, ca có In: hiện trên thẻ Check-in', 'CHECK_IN', 'MORNING', { inMorning: at('08:05'), outMorning: at('10:30') }, at('12:30'), done('08:05', '10:30')],
  ['Out lúc tan ca: không hiện trên thẻ Check-in', 'CHECK_IN', 'MORNING', { inMorning: at('08:00'), outMorning: at('12:00') }, at('12:30'), done('08:00')],
  ['Out sớm chấm hộ, ca chưa có In, khung đã đóng: expired giữ Out sớm', 'CHECK_IN', 'MORNING', { outMorning: at('10:30') }, at('12:30'), expired('10:30')],
  ['Out sớm chấm hộ, ca chưa có In, trong khung: open', 'CHECK_IN', 'MORNING', { outMorning: at('10:30') }, at('11:00'), { ...open('12:00'), earlyOutAt: at('10:30') }],

  // Thẻ Check-out chưa có Out.
  ['trước khung Out, ca chưa có In: notOpen, mở và đổi lúc hết ca', 'CHECK_OUT', 'MORNING', null, at('11:00'), notOpen('12:00')],
  ['trước khung Out chiều, ca chưa có In: notOpen, mở lúc 17:30', 'CHECK_OUT', 'AFTERNOON', null, at('16:00'), notOpen('17:30')],
  ['đúng giờ mở khung Out, ca chưa có In: open', 'CHECK_OUT', 'MORNING', null, at('12:00'), open('13:30')],
  ['trước khung Out, ca có In: Out sớm, đổi lúc hết ca', 'CHECK_OUT', 'MORNING', { inMorning: at('08:05') }, at('11:00'), { phase: { kind: 'early', endsAt: at('12:00') }, earlyOutAt: null, nextWindowEdgeAt: at('12:00') }],
  ['Out sớm chiều, ca có In: đổi lúc hết ca', 'CHECK_OUT', 'AFTERNOON', { inAfternoon: at('13:30') }, at('16:00'), { phase: { kind: 'early', endsAt: at('17:30') }, earlyOutAt: null, nextWindowEdgeAt: at('17:30') }],
  ['trước khung Out chiều, chỉ có In sáng: notOpen, không phải Out sớm', 'CHECK_OUT', 'AFTERNOON', { inMorning: at('08:05') }, at('16:00'), notOpen('17:30')],
  ['đúng giờ mở khung Out, ca có In: open, đổi lúc khung đóng', 'CHECK_OUT', 'MORNING', { inMorning: at('08:05') }, at('12:00'), open('13:30')],
  ['đúng giờ đóng khung Out, chưa có Out: expired', 'CHECK_OUT', 'MORNING', { inMorning: at('08:05') }, at('13:30'), expired()],
  ['Out chiều 23:58:59: còn mở, đổi lúc 23:59', 'CHECK_OUT', 'AFTERNOON', null, new Date(at('23:58').getTime() + 59_000), open('23:59')],
  ['Out chiều 23:59:00: expired', 'CHECK_OUT', 'AFTERNOON', null, at('23:59'), expired()],

  // Thẻ Check-out đã có Out: done ở mọi thời điểm.
  ['Out sớm đã ghi, trước khung: done', 'CHECK_OUT', 'MORNING', { inMorning: at('08:05'), outMorning: at('10:30') }, at('11:00'), done('10:30')],
  ['Out trong khung, xem sau giờ đóng: done', 'CHECK_OUT', 'MORNING', { outMorning: at('12:05') }, at('13:40'), done('12:05')],
  ['Out chấm hộ sau giờ đóng khung: done', 'CHECK_OUT', 'MORNING', { outMorning: at('14:00') }, at('15:00'), done('14:00')],

  // Ô nhập của thẻ Check-in (lý do muộn, ghi chú In muộn): chỉ còn trước giờ đóng khung In, kể cả In chấm hộ.
  ['In muộn, trước giờ đóng khung In: còn ô nhập tới 12:00', 'CHECK_IN', 'MORNING', { inMorning: at('08:20') }, at('11:59'), done('08:20', null, '12:00')],
  ['In muộn, đúng giờ đóng khung In: hết ô nhập', 'CHECK_IN', 'MORNING', { inMorning: at('08:20') }, at('12:00'), done('08:20')],
  ['In chiều, trước giờ đóng khung In chiều: còn ô nhập tới 17:30', 'CHECK_IN', 'AFTERNOON', { inAfternoon: at('13:50') }, at('14:00'), done('13:50', null, '17:30')],
  ['In chiều, sau giờ đóng khung In chiều: hết ô nhập', 'CHECK_IN', 'AFTERNOON', { inAfternoon: at('13:50') }, at('17:31'), done('13:50')],
  ['Out đã ghi trong khung In: thẻ Check-out không có ô nhập', 'CHECK_OUT', 'MORNING', { inMorning: at('08:05'), outMorning: at('10:30') }, at('10:40'), done('10:30')],
];

describe('punchCardStateOf: (thẻ, ca, bản ghi, now) → (phase, giờ đổi tiếp theo)', () => {
  test.each(rows)('%s', (_name, card, shift, record, now, expected) => {
    expect(punchCardStateOf({ card, shift, workDate: D, record: recordWith(record), now, shifts: SHIFTS })).toEqual(expected);
  });
});
