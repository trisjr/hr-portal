// Chỉ test dùng: hệ thống trên bộ nhớ của `overviewSetup`, thêm lượt đọc trang Công của tôi và thao tác vào ngày bất kỳ.
import type { MyMonthDayDto, MyMonthDto } from '@hr-portal/contract';
import { expect } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { ADMIN, MEMBER, overviewSetup, type OverviewSetupOptions } from '../overview/testing.js';
import type { PunchSlot } from '../shared/model/attendance.js';

/** Người xem mặc định: mã nhân viên của `MEMBER`. */
const PERSON = 'TNM001';

const SLOTS = ['inMorning', 'outMorning', 'inAfternoon', 'outAfternoon'] as const satisfies PunchSlot[];

/** Giờ các mốc của một ngày; mốc không ghi là không bấm. */
export type DayPunches = Partial<Record<PunchSlot, string>>;

export const FULL_DAY: DayPunches = { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30', outAfternoon: '17:30' };

export function myMonthSetup(date: string, time: string, o: Omit<OverviewSetupOptions, 'date'> = {}) {
  const s = overviewSetup(time, { ...o, date });
  const myMonth = async (month = '2026-12', upn = MEMBER): Promise<MyMonthDto> => {
    const res = await s.get(`/api/my-month/${month}`, upn);
    expect(res.status).toBe(200);
    return (await res.json()) as MyMonthDto;
  };
  /** Ngày `d` trên trang của `MEMBER`. */
  const day = async (d: string): Promise<MyMonthDayDto> => {
    const found = (await myMonth(d.slice(0, 7))).days.find((x) => x.date === d);
    if (found === undefined) throw new Error(`trang không có ngày ${d}`);
    return found;
  };
  /** Nhảy đồng hồ tới `t` ngày `d` rồi chạy các job tới hạn. */
  const jumpTo = async (d: string, t: string) => {
    s.h.clock.set(vn(d, t));
    await s.h.jobs.tick();
  };
  /** `MEMBER` tự bấm các mốc của ngày `d` qua site, mỗi mốc đúng giờ của nó; `note` là ghi chú mốc gửi kèm. */
  const punchDay = async (d: string, punches: DayPunches, note: Partial<Record<PunchSlot, string>> = {}) => {
    for (const slot of SLOTS) {
      const t = punches[slot];
      if (t === undefined) continue;
      s.h.clock.set(vn(d, t));
      await s.act(MEMBER, {
        verb: 'punch',
        personnelId: PERSON,
        workDate: d,
        card: slot.startsWith('in') ? 'CHECK_IN' : 'CHECK_OUT',
        shift: slot.endsWith('Morning') ? 'MORNING' : 'AFTERNOON',
        choice: 'confirm',
        ...(note[slot] === undefined ? {} : { note: note[slot] }),
      });
    }
  };
  /** Admin chấm hộ một mốc cho `MEMBER` qua site. */
  const proxy = async (d: string, slot: PunchSlot, t: string, reason: string) => {
    const res = await s.act(ADMIN, { verb: 'proxy', mode: 'one', personnelId: PERSON, slot, workDate: d, time: t, reason });
    expect(JSON.stringify(res)).toContain('Recorded');
  };
  return { ...s, myMonth, day, jumpTo, punchDay, proxy };
}

export type MyMonthSetup = ReturnType<typeof myMonthSetup>;
