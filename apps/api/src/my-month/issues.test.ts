// Khối Điểm cần xử lý của trang Công của tôi (#380): điểm nào có trong danh sách, hết khi nào, và thuộc tháng nào.
import type { AttendanceIssueDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { ADMIN, MEMBER } from '../overview/testing.js';
import { parseLocalDate } from '../shared/time.js';
import { FULL_DAY, myMonthSetup, type MyMonthSetup } from './testing.js';

const MON = '2026-12-07';

/** Các điểm trên trang tháng 12/2026 của `MEMBER`. */
const issues = async (s: MyMonthSetup): Promise<AttendanceIssueDto[]> => ((await s.myMonth()).issues ?? []).flatMap((g) => g.items);

/** `MEMBER` thêm một dòng logwork cho ngày `date` lúc này. */
async function addLogwork(s: MyMonthSetup, date: string) {
  await s.h.repos.logworkProjects.add('HR Portal');
  const res = await s.act(MEMBER, { verb: 'addLogwork', personnelId: 'TNM001', workDate: date, project: 'HR Portal', content: 'Viết API', links: '' });
  expect(res.kind).toBe('view');
}

describe('Ca thiếu mốc', () => {
  test('quên Out chiều: 23:58 chưa có, 23:59 có, Admin chấm hộ thì hết', async () => {
    const s = myMonthSetup(MON, '07:55');
    await s.punchDay(MON, { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30' });
    await addLogwork(s, MON);
    await s.jumpTo(MON, '23:58');
    expect(await issues(s)).toEqual([]);
    await s.jumpTo(MON, '23:59');
    expect(await issues(s)).toEqual([{ kind: 'missingEntry', date: MON, shift: 'AFTERNOON', slots: ['outAfternoon'] }]);
    await s.proxy(MON, 'outAfternoon', '17:30', 'quên bấm');
    expect(await issues(s)).toEqual([]);
  });
});

describe('Ca vắng', () => {
  const absent = (checkInClosesAt: string | null) => ({ kind: 'absentShift', date: MON, shift: 'MORNING', checkInClosesAt });
  const NOON = '2026-12-07T05:00:00.000Z';

  test('từ 08:30 tới khi Admin quyết, kể cả Pending; khung In còn mở thì kèm giờ đóng khung', async () => {
    const s = myMonthSetup(MON, '08:29');
    expect(await issues(s)).toEqual([]);
    await s.at('08:30');
    expect(await issues(s)).toEqual([absent(NOON)]);
    await s.decideAbsence('TNM001', 'MORNING', 'pending');
    await s.at('11:59');
    expect(await issues(s)).toEqual([absent(NOON)]);
    // Khung In đóng: vẫn là một ca vắng, không thành thêm một ca thiếu mốc.
    await s.at('12:00');
    expect(await issues(s)).toEqual([absent(null)]);
    // Quyết "Full day" phủ cả ca chiều: ca chiều không mốc nào cũng không thành ca thiếu mốc.
    await s.decideAbsence('TNM001', 'MORNING', 'Ro', true);
    expect(await issues(s)).toEqual([]);
    await s.at('23:59');
    expect(await issues(s)).toEqual([]);
  });

  test('có mốc In thì hết; ca đó kết thúc mà thiếu Out thì là ca thiếu mốc', async () => {
    const s = myMonthSetup(MON, '08:30');
    await s.h.jobs.tick();
    expect(await issues(s)).toEqual([absent(NOON)]);
    await s.punchDay(MON, { inMorning: '09:00' });
    await s.at('13:29');
    expect(await issues(s)).toEqual([]);
    await s.at('13:30');
    expect(await issues(s)).toEqual([{ kind: 'missingEntry', date: MON, shift: 'MORNING', slots: ['outMorning'] }]);
  });

  test('In được chấm hộ sau khi khung In đóng: hết ca vắng, thành ca thiếu mốc vì còn thiếu Out', async () => {
    const s = myMonthSetup(MON, '08:30');
    await s.h.jobs.tick();
    await s.at('13:30');
    expect(await issues(s)).toEqual([absent(null)]);
    await s.proxy(MON, 'inMorning', '08:00', 'quên bấm');
    expect(await issues(s)).toEqual([{ kind: 'missingEntry', date: MON, shift: 'MORNING', slots: ['outMorning'] }]);
  });

  test('HR thêm Ngày lễ hoặc nghỉ phép cho ngày đó: hết, dù Admin chưa quyết', async () => {
    const s = myMonthSetup(MON, '08:30');
    await s.h.jobs.tick();
    await s.at('14:00');
    expect(await issues(s)).toHaveLength(2);
    s.h.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate(MON), type: 'P', half: 'AFTERNOON' }]);
    await s.h.cache.refresh();
    expect(await issues(s)).toEqual([absent(null)]);
    s.h.repos.holidays.seed([{ date: parseLocalDate(MON), name: 'Nghỉ bù' }]);
    await s.h.cache.refresh();
    expect(await issues(s)).toEqual([]);
  });
});

describe('Ngày thiếu logwork', () => {
  const missing = { kind: 'missingLogwork', date: MON };

  /** `MEMBER` làm đủ hai ca, không ghi logwork, tới 23:59. */
  const missedDay = async () => {
    const s = myMonthSetup(MON, '07:55');
    await s.punchDay(MON, FULL_DAY);
    await s.jumpTo(MON, '23:59');
    const day = parseLocalDate(MON);
    const requestId = (await s.h.repos.requests.listInRange(day, day)).find((r) => r.type === 'NO_LOGWORK' && r.personnelId === 'TNM001')!.requestId;
    const decide = async (decision: 'approve' | 'pending' | 'reject') => {
      const version = String((await s.h.repos.requests.get(requestId))!.version);
      const res = await s.act(ADMIN, { verb: 'decide', requestId, decision, note: '', from: 'approval', version });
      expect(res.kind).toBe('view');
    };
    return { s, decide };
  };

  test('có từ cuối ngày, kể cả khi Admin để Pending; thêm dòng logwork thì hết, xóa dòng thì có lại', async () => {
    const { s, decide } = await missedDay();
    expect(await issues(s)).toEqual([missing]);
    await decide('pending');
    expect(await issues(s)).toEqual([missing]);
    await addLogwork(s, MON);
    expect(await issues(s)).toEqual([]);
    const [line] = await s.h.repos.logworkEntries.listDay('TNM001', parseLocalDate(MON));
    await s.act(MEMBER, { verb: 'deleteLogwork', personnelId: 'TNM001', workDate: MON, lineId: line!.lineId });
    expect(await issues(s)).toEqual([missing]);
  });

  test('Admin Accept hoặc Reject: hết', async () => {
    for (const decision of ['approve', 'reject'] as const) {
      const { s, decide } = await missedDay();
      expect(await issues(s)).toEqual([missing]);
      await decide(decision);
      expect(await issues(s)).toEqual([]);
    }
  });

  test('ngày đó không còn là ngày làm việc: hết, dù Admin chưa quyết', async () => {
    const { s } = await missedDay();
    expect(await issues(s)).toEqual([missing]);
    s.h.repos.holidays.seed([{ date: parseLocalDate(MON), name: 'Nghỉ bù' }]);
    await s.h.cache.refresh();
    expect(await issues(s)).toEqual([]);
  });
});

test('đi muộn, về sớm và đơn Ân hạn đang chờ không phải điểm cần xử lý', async () => {
  const s = myMonthSetup(MON, '07:55');
  await s.punchDay(MON, { inMorning: '08:20' });
  await s.act(MEMBER, { verb: 'lateReason', personnelId: 'TNM001', workDate: MON, shift: 'MORNING', reason: 'Kẹt xe' });
  await s.punchDay(MON, { outMorning: '12:00', inAfternoon: '13:50', outAfternoon: '17:00' }, { outAfternoon: 'Đi khám' });
  await addLogwork(s, MON);
  await s.jumpTo(MON, '23:59');
  const day = await s.day(MON);
  expect([day.shifts.MORNING.lateMinutes, day.shifts.AFTERNOON.lateMinutes, day.shifts.AFTERNOON.earlyMinutes]).toEqual([20, 20, 30]);
  expect(day.shifts.MORNING.code).toBe('PENDING');
  expect(await issues(s)).toEqual([]);
});

describe('tháng', () => {
  const DEC = { month: '2026-12', closesAt: '2027-01-01T03:30:00.000Z' };
  const JAN = { month: '2027-01', closesAt: '2027-02-01T03:30:00.000Z' };
  const forgotOut = { kind: 'missingEntry', date: '2026-12-31', shift: 'AFTERNOON', slots: ['outAfternoon'] };
  const absentToday = { kind: 'absentShift', date: '2027-01-01', shift: 'MORNING', checkInClosesAt: '2027-01-01T05:00:00.000Z' };
  const groupsOf = async (s: MyMonthSetup, month: string) => (await s.myMonth(month)).issues;

  test('quên Out chiều ngày cuối tháng: 23:58 chưa có, 23:59 có', async () => {
    const s = myMonthSetup('2026-12-31', '07:55', { goLiveDate: '2026-12-31' });
    await s.punchDay('2026-12-31', { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30' });
    await addLogwork(s, '2026-12-31');
    await s.jumpTo('2026-12-31', '23:58');
    expect(await groupsOf(s, '2026-12')).toEqual([]);
    await s.jumpTo('2026-12-31', '23:59');
    expect(await groupsOf(s, '2026-12')).toEqual([{ ...DEC, items: [forgotOut] }]);
  });

  test('ngày 1 trước 10:30: trang tháng này kèm điểm của tháng trước với giờ chốt riêng; từ 10:30 thì hết', async () => {
    const s = myMonthSetup('2026-12-31', '07:55', { goLiveDate: '2026-12-30' });
    await s.punchDay('2026-12-31', { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30' });
    await addLogwork(s, '2026-12-31');
    await s.jumpTo('2026-12-31', '23:59');
    await s.jumpTo('2027-01-01', '08:30');
    // Ngày go-live 30/12 không ai bấm gì, job ca vắng không chạy: hai ca thiếu cả In lẫn Out.
    const dec = [
      forgotOut,
      { kind: 'missingEntry', date: '2026-12-30', shift: 'MORNING', slots: ['inMorning', 'outMorning'] },
      { kind: 'missingEntry', date: '2026-12-30', shift: 'AFTERNOON', slots: ['inAfternoon', 'outAfternoon'] },
    ];
    await s.jumpTo('2027-01-01', '10:29');
    expect(await groupsOf(s, '2027-01')).toEqual([
      { ...DEC, items: dec },
      { ...JAN, items: [absentToday] },
    ]);
    expect(await groupsOf(s, '2026-12')).toEqual([{ ...DEC, items: dec }]);

    await s.jumpTo('2027-01-01', '10:30');
    expect(await groupsOf(s, '2027-01')).toEqual([{ ...JAN, items: [absentToday] }]);
    expect(await s.myMonth('2026-12')).not.toHaveProperty('issues');
  });
});
