// D1 (plan P2 mục 5): mọi mốc giờ có job; 4 kịch bản ngày, tua `FakeClock` theo nhịp 30 giây, so khớp toàn bộ
// danh sách thẻ (giờ, người nhận, loại). Thẻ gửi ở nhịp `tick` đầu tiên của slot, nên giờ gửi đúng bằng `slot.at`.
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { SHIFTS } from '../shared/testing/fixtures.js';
import { attendanceRules } from '../domain/index.js';
import { workCalendar } from '../shared/calendar.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { targetLabel } from '../shared/ports/card-sender.js';
import { loadReport } from '../site/reports.js';
import { parseLocalDate, parseLocalTime, type LocalDate } from '../shared/time.js';
import { daySlots } from './schedule.js';
import { cardLabel, punch, runClock, sentCards, vnClock, type ClockEvent } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

/** Báo cáo vai Admin gửi tới Admin `Active`, CEO `Active` và owner. */
const ADMIN_TARGETS = ['TNM020', 'TNM021', 'TNM030', HARNESS_OWNER_EMAIL];
const HEADS = ['TNM010', 'TNM011', 'TNM012'];
/** Người phải chấm công trong fixture (CEO có `AttendanceRequired = Không`). */
const REQUIRED = ['TNM001', 'TNM002', 'TNM003', 'TNM010', 'TNM011', 'TNM012', 'TNM020', 'TNM021'];

type Row = [string, string, string];

const rows = (time: string, label: string, who: string[]): Row[] => who.map((w) => [`${time}:00`, w, label]);
const sorted = (list: Row[]) => [...list].sort((a, b) => a.join('|').localeCompare(b.join('|')));
const except = (list: string[], ...out: string[]) => list.filter((p) => !out.includes(p));
/** Báo cáo kỳ `period` tới Admin, CEO và owner, mỗi Head. */
const reports = (time: string, period: 'DAILY' | 'WEEKLY'): Row[] => [
  ...rows(time, `REPORT ${period} Admin`, ADMIN_TARGETS),
  ...rows(time, `REPORT ${period} Head`, HEADS),
];

/** Một ngày làm việc bình thường của người `who`, theo giờ ca mặc định. */
function fullDay(h: Harness, date: string, who: string[], times = ['08:02', '12:06', '13:32', '17:36']): ClockEvent[] {
  const [inAm, outAm, inPm, outPm] = times as [string, string, string, string];
  return who.flatMap((p) => [
    { at: vn(date, inAm), run: () => punch(h, p, 'CHECK_IN', 'MORNING') },
    { at: vn(date, outAm), run: () => punch(h, p, 'CHECK_OUT', 'MORNING') },
    { at: vn(date, inPm), run: () => punch(h, p, 'CHECK_IN', 'AFTERNOON') },
    { at: vn(date, outPm), run: () => punch(h, p, 'CHECK_OUT', 'AFTERNOON') },
  ]);
}

/** Mọi người trong `REQUIRED` có một dòng logwork ngày `date`: job cuối ngày không có ngày thiếu logwork. */
async function logworkOk(h: Harness, date: LocalDate) {
  for (const personnelId of REQUIRED) {
    await h.repos.logworkEntries.add({ personnelId, workDate: date, addedAt: h.clock.now(), project: 'Dev', content: 'Làm job', links: [], detail: null });
  }
}

/** Chạy tiếp tới sáng hôm sau và khởi động lại process: không thêm thẻ nào. */
async function expectNoMoreCards(h: Harness, nextMorning: Date) {
  const before = sentCards(h);
  await runClock(h, new Date(h.clock.now().getTime() + 30 * 60_000));
  h.restart();
  await h.jobs.bootstrap();
  await runClock(h, nextMorning);
  expect(sentCards(h)).toEqual(before);
}

describe('D1: kịch bản ngày', () => {
  test('ngày thường (Thứ 2): đúng giờ, đúng người, không thiếu, không trùng; nghỉ phép, thiếu mốc, thiếu logwork', async () => {
    const D = parseLocalDate('2026-12-07');
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    h.repos.leaves.seed([
      { personnelId: 'TNM002', date: D, type: 'P', half: 'MORNING' },
      { personnelId: 'TNM021', date: D, type: 'P', half: 'FULL_DAY' },
    ]);
    const events: ClockEvent[] = [
      ...fullDay(h, D, ['TNM001', 'TNM010', 'TNM011', 'TNM012']),
      // TNM002 nghỉ sáng: chỉ làm ca chiều.
      { at: vn(D, '13:31'), run: () => punch(h, 'TNM002', 'CHECK_IN', 'AFTERNOON') },
      { at: vn(D, '17:40'), run: () => punch(h, 'TNM002', 'CHECK_OUT', 'AFTERNOON') },
      // TNM003 quên In chiều.
      { at: vn(D, '08:03'), run: () => punch(h, 'TNM003', 'CHECK_IN', 'MORNING') },
      { at: vn(D, '12:02'), run: () => punch(h, 'TNM003', 'CHECK_OUT', 'MORNING') },
      { at: vn(D, '17:36'), run: () => punch(h, 'TNM003', 'CHECK_OUT', 'AFTERNOON') },
      // TNM020 không check-out chiều.
      { at: vn(D, '08:04'), run: () => punch(h, 'TNM020', 'CHECK_IN', 'MORNING') },
      { at: vn(D, '12:03'), run: () => punch(h, 'TNM020', 'CHECK_OUT', 'MORNING') },
      { at: vn(D, '13:33'), run: () => punch(h, 'TNM020', 'CHECK_IN', 'AFTERNOON') },
    ];
    // Không ai có dòng logwork hôm nay: 23:59 mỗi người phải logwork có ca X có một ngày thiếu logwork vào Nhóm Admin.

    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-08', '00:00'), events);

    // TNM020, TNM021 là Admin, không phải logwork.
    const MISSING_LOGWORK = except(REQUIRED, 'TNM020', 'TNM021');
    const morning = except(REQUIRED, 'TNM002', 'TNM021');
    const afternoon = except(REQUIRED, 'TNM021');
    expect(sentCards(h)).toEqual(
      sorted([
        ...rows('08:00', 'CHECK_IN MORNING', morning),
        // TNM003, TNM020 đã Out trước 12:05 nên không bị nhắc.
        ...rows('12:05', 'CHECK_OUT MORNING', except(morning, 'TNM003', 'TNM020')),
        ...rows('13:30', 'CHECK_IN AFTERNOON', afternoon),
        // TNM003 chưa In chiều lúc 14:00: một ca vắng vào Nhóm Admin, tin gộp cho hai Head của Pixel.
        ...rows('14:00', 'ABSENT_SHIFT AFTERNOON TNM003', ['ADMIN_CHAT']),
        ...rows('14:00', 'ABSENT_DIGEST AFTERNOON 1', ['TNM011', 'TNM012']),
        ...rows('17:35', 'CHECK_OUT AFTERNOON', afternoon),
        ...reports('18:00', 'DAILY'),
        ...rows('23:59', 'APPROVAL', MISSING_LOGWORK.map(() => 'ADMIN_CHAT')),
      ]),
    );
    const noLogwork = (await h.repos.requests.listInRange(D, D)).filter((r) => r.type === 'NO_LOGWORK');
    expect(noLogwork.map((r) => r.personnelId).sort()).toEqual(MISSING_LOGWORK);
    // Logwork là dòng nhập trên site: không có ADMIN_ALERT về đọc logwork.
    expect(h.recorder.sent.filter((s) => s.intent.kind === 'ADMIN_ALERT')).toEqual([]);
    await expectNoMoreCards(h, vn('2026-12-08', '07:55'));
  });

  test('ngày làm việc cuối tuần ISO (Thứ 6): báo cáo tuần cũng gửi lúc 18:00 cho Admin, owner, Head và CEO', async () => {
    const D = parseLocalDate('2026-12-11');
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await logworkOk(h, D);
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-12', '00:00'), fullDay(h, D, REQUIRED));

    expect(sentCards(h)).toEqual(
      sorted([
        ...rows('08:00', 'CHECK_IN MORNING', REQUIRED),
        ...rows('12:05', 'CHECK_OUT MORNING', REQUIRED),
        ...rows('13:30', 'CHECK_IN AFTERNOON', REQUIRED),
        ...rows('17:35', 'CHECK_OUT AFTERNOON', REQUIRED),
        ...reports('18:00', 'DAILY'),
        ...reports('18:00', 'WEEKLY'),
      ]),
    );
    await expectNoMoreCards(h, vn('2026-12-12', '07:55'));
  });

  test('ngày lễ (Thứ 6 nghỉ lễ): không thẻ nào trong ngày lễ; báo cáo tuần chuyển về Thứ 5', async () => {
    const thu = parseLocalDate('2026-12-10');
    const fri = parseLocalDate('2026-12-11');
    const h = createHarness({ now: vn(thu, '07:55'), goLiveDate: thu });
    h.repos.holidays.seed([{ date: fri, name: 'Lễ thử' }]);
    await logworkOk(h, thu);
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-12', '00:00'), fullDay(h, thu, REQUIRED));

    const cards = sentCards(h);
    // 2 Admin Active, CEO, owner và 3 Head.
    expect(cards.filter(([, , label]) => label.includes('WEEKLY')).length).toBe(7);
    expect(cards).toEqual(
      sorted([
        ...rows('08:00', 'CHECK_IN MORNING', REQUIRED),
        ...rows('12:05', 'CHECK_OUT MORNING', REQUIRED),
        ...rows('13:30', 'CHECK_IN AFTERNOON', REQUIRED),
        ...rows('17:35', 'CHECK_OUT AFTERNOON', REQUIRED),
        ...reports('18:00', 'DAILY'),
        ...reports('18:00', 'WEEKLY'),
      ]),
    );
    expect(h.recorder.sent.every((s) => s.intent.workDate === thu)).toBe(true);
    await expectNoMoreCards(h, vn('2026-12-12', '07:55'));
  });

  describe('Thứ 7 12/12 (nhảy giờ tới 18:00 Thứ 6 rồi 18:00 Thứ 7, không tua)', () => {
    const fri = parseLocalDate('2026-12-11');
    const sat = parseLocalDate('2026-12-12');

    /** Báo cáo đã gửi: `[ngày công giờ VN, người nhận, loại]`. Tuần không có Ngày làm thay xem test Thứ 6 ở trên. */
    async function reportsAround(swap: boolean): Promise<{ h: Harness; sent: Row[] }> {
      const h = createHarness({ now: vn(fri, '17:58'), goLiveDate: fri });
      if (swap) h.repos.swapWorkdays.seed([{ date: sat, name: 'Làm bù' }]);
      await h.jobs.bootstrap();
      for (const date of [fri, sat]) {
        h.clock.set(vn(date, '18:00'));
        await h.jobs.tick();
      }
      const sent = sorted(
        h.recorder.sent
          .filter((s) => s.intent.kind === 'REPORT')
          .map((s): Row => [`${s.intent.workDate} ${vnClock(s.at)}`, targetLabel(s.target), cardLabel(s.intent)]),
      );
      return { h, sent };
    }
    const on = (date: LocalDate, period: 'DAILY' | 'WEEKLY'): Row[] =>
      reports('18:00', period).map(([time, who, label]) => [`${date} ${time}`, who, label]);

    test('Ngày làm thay: báo cáo ngày 18:00 Thứ 7 cho Admin, Head, CEO; báo cáo tuần chuyển từ Thứ 6 sang 18:00 Thứ 7', async () => {
      const { h, sent } = await reportsAround(true);
      expect(sent).toEqual(sorted([...on(fri, 'DAILY'), ...on(sat, 'DAILY'), ...on(sat, 'WEEKLY')]));
      // Báo cáo ngày của Thứ 7 tính 2 ca cho mỗi người phải chấm công (8 người, không ai bấm), như một ngày làm việc.
      const daily = await loadReport(h.siteDeps, { period: 'DAILY', audience: { role: 'Admin' }, date: sat });
      expect(daily.sections.find((s) => s.heading === 'Shift Status')).toMatchObject({ summary: '16 scheduled shifts: 16 missing.' });
    });

    test('Thứ 7 thường: không báo cáo nào, báo cáo tuần vẫn 18:00 Thứ 6', async () => {
      expect((await reportsAround(false)).sent).toEqual(sorted([...on(fri, 'DAILY'), ...on(fri, 'WEEKLY')]));
    });
  });

  test('ngày thường, Out chiều lúc 19:30: không thẻ OT, không slot OT, bản ghi không có giờ OT', async () => {
    const D = parseLocalDate('2026-12-08');
    const h = createHarness({ now: vn(D, '07:55'), goLiveDate: D });
    await logworkOk(h, D);
    const events: ClockEvent[] = [
      ...fullDay(h, D, except(REQUIRED, 'TNM001')),
      ...fullDay(h, D, ['TNM001']).slice(0, 3),
      { at: vn(D, '19:30'), run: () => punch(h, 'TNM001', 'CHECK_OUT', 'AFTERNOON') },
    ];
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-09', '00:00'), events);

    expect(sentCards(h)).toEqual(
      sorted([
        ...rows('08:00', 'CHECK_IN MORNING', REQUIRED),
        ...rows('12:05', 'CHECK_OUT MORNING', REQUIRED),
        ...rows('13:30', 'CHECK_IN AFTERNOON', REQUIRED),
        ...rows('17:35', 'CHECK_OUT AFTERNOON', REQUIRED),
        ...reports('18:00', 'DAILY'),
      ]),
    );
    expect(new Set(h.recorder.sent.map((s) => s.intent.kind))).toEqual(new Set(['CHECK_IN', 'CHECK_OUT', 'REPORT']));
    const slotKinds = daySlots({ date: D, calendar: workCalendar([]), shifts: SHIFTS, checkOutReminderDelayMinutes: 5, goLiveDate: D, rules: attendanceRules }).map((s) => s.kind);
    expect(slotKinds.sort()).toEqual(
      ['ABSENT_AM', 'ABSENT_PM', 'CHAIN_1800', 'CHECK_IN_AM', 'CHECK_IN_PM', 'CHECK_OUT_AM', 'CHECK_OUT_PM', 'END_OF_DAY'],
    );
    const record = await h.repos.attendance.get(recordIdOf(D, 'TNM001'));
    expect(record).toMatchObject({ outAfternoon: vn(D, '19:30'), dailyCode: 'X', shortfallMinutes: 0 });
    expect(Object.keys(record!).filter((k) => /^ot/i.test(k))).toEqual([]);
    await expectNoMoreCards(h, vn('2026-12-09', '07:55'));
  });

  test('bộ ca khác (07:30–11:30, 13:00–17:00): giờ thẻ theo `config.shifts`, giờ báo cáo giữ 18:00', async () => {
    const D = parseLocalDate('2026-12-08');
    const shifts = {
      morning: { start: parseLocalTime('07:30'), end: parseLocalTime('11:30') },
      afternoon: { start: parseLocalTime('13:00'), end: parseLocalTime('17:00') },
      onTimeWindowMinutes: 10,
      checkInOpensBeforeMinutes: 15,
    };
    const h = createHarness({ now: vn(D, '07:25'), goLiveDate: D, shifts });
    await logworkOk(h, D);
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-09', '00:00'), fullDay(h, D, REQUIRED, ['07:31', '11:36', '13:01', '17:06']));

    expect(sentCards(h)).toEqual(
      sorted([
        ...rows('07:30', 'CHECK_IN MORNING', REQUIRED),
        ...rows('11:35', 'CHECK_OUT MORNING', REQUIRED),
        ...rows('13:00', 'CHECK_IN AFTERNOON', REQUIRED),
        ...rows('17:05', 'CHECK_OUT AFTERNOON', REQUIRED),
        ...reports('18:00', 'DAILY'),
      ]),
    );
    await expectNoMoreCards(h, vn('2026-12-09', '07:25'));
  });
});
