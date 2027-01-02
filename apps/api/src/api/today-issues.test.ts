// Số Điểm cần xử lý trên trang Hôm nay (#381): luôn bằng số điểm trang Công của tôi liệt kê cùng lúc.
import type { TodayDto } from '@hr-portal/contract';
import { expect, test } from 'vitest';
import { myMonthSetup, type MyMonthSetup } from '../my-month/testing.js';
import { CEO, HEAD, MEMBER, OWNER } from '../overview/testing.js';
import { parseLocalDate } from '../shared/time.js';

const MON = '2026-12-07';
const TUE = '2026-12-08';
/** Giờ chốt công tháng 12/2026: 10:30 ngày 01/01/2027. */
const DEC_CLOSES_AT = '2027-01-01T03:30:00.000Z';

const today = async (s: MyMonthSetup, upn = MEMBER): Promise<TodayDto> => (await (await s.get('/api/today', upn)).json()) as TodayDto;

/** `MEMBER` thêm một dòng logwork cho ngày `date` lúc này, để ngày đó không thành ngày thiếu logwork. */
async function addLogwork(s: MyMonthSetup, date: string) {
  await s.h.repos.logworkProjects.add('HR Portal');
  const res = await s.act(MEMBER, { verb: 'addLogwork', personnelId: 'TNM001', workDate: date, project: 'HR Portal', content: 'Viết API', links: '' });
  expect(res.kind).toBe('view');
}

/** `MEMBER` quên Out chiều ngày `date`, có ghi logwork, rồi hết ngày. */
async function forgetCheckOut(s: MyMonthSetup, date: string) {
  await s.punchDay(date, { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30' });
  await addLogwork(s, date);
  await s.jumpTo(date, '23:59');
}

test('quên Out chiều: sáng hôm sau Today ghi 1 điểm kèm giờ chốt, Admin chấm hộ thì hết', async () => {
  const s = myMonthSetup(MON, '07:55');
  expect((await today(s)).issues).toBeNull();
  await forgetCheckOut(s, MON);
  await s.jumpTo(TUE, '07:50');
  expect((await today(s)).issues).toEqual({ count: 1, closesAt: DEC_CLOSES_AT });
  await s.proxy(MON, 'outAfternoon', '17:30', 'quên bấm');
  expect((await today(s)).issues).toBeNull();
});

test('quên Out chiều ngày cuối tháng: 23:58 chưa có điểm, 23:59 có', async () => {
  const s = myMonthSetup('2026-12-31', '07:55', { goLiveDate: '2026-12-31' });
  await s.punchDay('2026-12-31', { inMorning: '08:00', outMorning: '12:00', inAfternoon: '13:30' });
  await addLogwork(s, '2026-12-31');
  await s.jumpTo('2026-12-31', '23:58');
  expect((await today(s)).issues).toBeNull();
  await s.jumpTo('2026-12-31', '23:59');
  expect((await today(s)).issues).toEqual({ count: 1, closesAt: DEC_CLOSES_AT });
});

test('ngày 1 trước 10:30: đếm cả điểm tháng trước như trang Công của tôi, ghi giờ chốt gần nhất; từ 10:30 chỉ còn tháng này', async () => {
  const s = myMonthSetup('2026-12-31', '07:55', { goLiveDate: '2026-12-31' });
  /** Số điểm trang Công của tôi của tháng này đang liệt kê. */
  const listed = async () => ((await s.myMonth('2027-01')).issues ?? []).flatMap((g) => g.items).length;
  await forgetCheckOut(s, '2026-12-31');
  // 08:30 ngày 01/01, ngày làm việc trong test này, chưa Check-in: thêm một ca vắng của tháng 1.
  await s.jumpTo('2027-01-01', '08:30');
  await s.jumpTo('2027-01-01', '10:29');
  expect((await today(s)).issues).toEqual({ count: 2, closesAt: DEC_CLOSES_AT });
  expect(await listed()).toBe(2);
  await s.jumpTo('2027-01-01', '10:30');
  expect((await today(s)).issues).toEqual({ count: 1, closesAt: '2027-02-01T03:30:00.000Z' });
  expect(await listed()).toBe(1);
});

test('ngày 1 là Ngày lễ: 10:29 vẫn còn điểm của tháng trước, 10:30 thì hết', async () => {
  const s = myMonthSetup('2026-12-31', '07:55', { goLiveDate: '2026-12-31' });
  s.h.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
  await s.h.cache.refresh();
  await forgetCheckOut(s, '2026-12-31');
  await s.jumpTo('2027-01-01', '10:29');
  expect(await today(s)).toMatchObject({ dayOff: { kind: 'holiday' }, issues: { count: 1, closesAt: DEC_CLOSES_AT } });
  await s.jumpTo('2027-01-01', '10:30');
  expect((await today(s)).issues).toBeNull();
});

test('cuối tuần và ngày nghỉ phép vẫn có số điểm', async () => {
  const s = myMonthSetup('2026-12-10', '07:55', { goLiveDate: '2026-12-10' });
  s.h.repos.leaves.seed([{ personnelId: 'TNM001', date: parseLocalDate('2026-12-11'), type: 'P', half: 'FULL_DAY' }]);
  await s.h.cache.refresh();
  await forgetCheckOut(s, '2026-12-10');
  const issues = { count: 1, closesAt: DEC_CLOSES_AT };
  await s.jumpTo('2026-12-11', '09:00');
  expect(await today(s)).toMatchObject({ dayOff: { kind: 'leave' }, issues });
  await s.jumpTo('2026-12-12', '09:00');
  expect(await today(s)).toMatchObject({ dayOff: { kind: 'weekend' }, issues });
});

test('người không phải chấm công và owner không có hồ sơ: không bao giờ có điểm', async () => {
  const s = myMonthSetup(MON, '07:55');
  await s.jumpTo(TUE, '07:50');
  // Hôm qua không ai bấm mốc nào.
  expect((await today(s, HEAD)).issues).not.toBeNull();
  expect((await today(s, CEO)).issues).toBeNull();
  expect((await today(s, OWNER)).issues).toBeNull();
});
