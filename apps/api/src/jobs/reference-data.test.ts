import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { vn } from '../bot/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { parseLocalDate, type LocalDate } from '../shared/time.js';
import { createReferenceData, type ReferenceDataWriter } from './reference-data.js';
import { createHarness, type Harness } from './testing/harness.js';

// 07/12 09:00, go-live 01/11: tháng 11 đã chốt lúc 10:30 ngày 01/12 nhưng ngày của tháng 11 vẫn sửa được.
const NOW = vn('2026-12-07', '09:00');
const OPEN_DAY = parseLocalDate('2026-12-03');
const CLOSED_DAY = parseLocalDate('2026-11-20');
const FAR = parseLocalDate('2027-01-01');
/** Thứ 7 còn mở và Thứ 7 của tháng trước đã chốt. */
const OPEN_SATURDAY = parseLocalDate('2026-12-05');
const CLOSED_SATURDAY = parseLocalDate('2026-11-21');
/** Khoảng cache phủ lúc 07/12: từ đầu tháng trước tới hôm nay + 62. Hỏi rộng hơn thì cache đọc thẳng repo gốc. */
const ALL = [parseLocalDate('2026-11-01'), parseLocalDate('2027-02-07')] as const;

async function setup() {
  const h = createHarness({ now: NOW, goLiveDate: parseLocalDate('2026-11-01') });
  await h.cache.refresh();
  return { h, data: h.siteDeps.referenceData };
}

/** Ngày lễ đọc qua port cache, `[ngày, tên]` theo ngày. */
const cachedHolidays = async (h: Harness) => (await h.cache.holidays.listInRange(...ALL)).map((x) => [x.date, x.name]).sort();
const cachedSwapWorkdays = async (h: Harness) => (await h.cache.swapWorkdays.listInRange(...ALL)).map((x) => [x.date, x.name]).sort();

/** TNM001 bấm đủ hai ca đúng giờ ngày `date`. */
async function punched(h: Harness, date: LocalDate, dailyCode: string | null = null) {
  const tnm001 = h.people.find((p) => p.personnelId === 'TNM001')!;
  const base = emptyRecord(tnm001, date);
  await h.repos.attendance.mutate(base.recordId, () => ({
    ...base,
    inMorning: vn(date, '08:00'),
    outMorning: vn(date, '12:00'),
    inAfternoon: vn(date, '13:30'),
    outAfternoon: vn(date, '17:30'),
    dailyCode,
  }));
}

const codeOf = async (h: Harness, date: LocalDate, personnelId = 'TNM001') =>
  (await h.repos.attendance.get(recordIdOf(date, personnelId)))?.dailyCode ?? null;

describe('Ngày lễ', () => {
  test('thêm: trả các Ngày lễ đã ghi, đọc qua cache thấy ngay', async () => {
    const { h, data } = await setup();
    const result = await data.addHolidays([FAR], 'Tết Dương lịch');
    expect(result).toEqual({ added: [expect.objectContaining({ date: FAR, name: 'Tết Dương lịch' })] });
    expect(await cachedHolidays(h)).toEqual([[FAR, 'Tết Dương lịch']]);
  });

  test('thêm: tính lại công ngay, cả ngày còn mở lẫn ngày của tháng trước đã chốt', async () => {
    const { h, data } = await setup();
    await punched(h, OPEN_DAY);
    await punched(h, CLOSED_DAY);
    // Lượt quét đã chạy trước đó: lượt sau phải tìm ra Ngày lễ mới qua so sánh.
    await h.jobs.rescanLeaves();
    expect(await codeOf(h, OPEN_DAY)).toBe('X');

    await data.addHolidays([CLOSED_DAY], 'Nghỉ công ty');
    await data.addHolidays([OPEN_DAY], 'Nghỉ công ty');

    expect(await codeOf(h, OPEN_DAY)).toBe('L');
    expect(await codeOf(h, CLOSED_DAY)).toBe('L');
  });

  test('đổi tên: đọc qua cache thấy tên mới ngay, không tính lại công', async () => {
    const { h, data } = await setup();
    await punched(h, OPEN_DAY);
    await punched(h, CLOSED_DAY);
    await data.addHolidays([OPEN_DAY, CLOSED_DAY], 'Nghỉ công ty');
    const before = [...(await h.repos.attendance.listInRange(OPEN_DAY, OPEN_DAY)), ...(await h.repos.attendance.listInRange(CLOSED_DAY, CLOSED_DAY))];
    expect(before.length).toBeGreaterThan(0);
    // Ghi đè mã ngày: lượt tính lại nào chạy sẽ đưa về L.
    for (const r of before) await h.repos.attendance.mutate(r.recordId, (x) => ({ ...x!, dailyCode: 'Z' }));

    const result = await data.renameHolidays([CLOSED_DAY, OPEN_DAY], 'Nghỉ bù');

    expect(result).toEqual({
      renamed: [expect.objectContaining({ date: CLOSED_DAY, name: 'Nghỉ bù' }), expect.objectContaining({ date: OPEN_DAY, name: 'Nghỉ bù' })],
    });
    expect(await cachedHolidays(h)).toEqual([
      [CLOSED_DAY, 'Nghỉ bù'],
      [OPEN_DAY, 'Nghỉ bù'],
    ]);
    for (const r of before) expect(await codeOf(h, r.workDate, r.personnelId)).toBe('Z');
  });

  test('xóa: đọc qua cache không còn, tính lại công ngay cả ngày của tháng trước đã chốt', async () => {
    const { h, data } = await setup();
    await punched(h, OPEN_DAY);
    await punched(h, CLOSED_DAY);
    await data.addHolidays([OPEN_DAY, CLOSED_DAY, FAR], 'Nghỉ công ty');
    expect(await codeOf(h, OPEN_DAY)).toBe('L');
    expect(await codeOf(h, CLOSED_DAY)).toBe('L');

    expect(await data.deleteHolidays([OPEN_DAY, CLOSED_DAY])).toEqual({ deleted: [CLOSED_DAY, OPEN_DAY] });

    expect(await cachedHolidays(h)).toEqual([[FAR, 'Nghỉ công ty']]);
    expect(await codeOf(h, OPEN_DAY)).toBe('X');
    expect(await codeOf(h, CLOSED_DAY)).toBe('X');
  });
});

describe('Ngày làm thay', () => {
  test('thêm: trả Ngày làm thay đã ghi, đọc qua cache thấy ngay; tính lại công cả Thứ 7 của tháng trước đã chốt', async () => {
    const { h, data } = await setup();
    await punched(h, OPEN_SATURDAY);
    await punched(h, CLOSED_SATURDAY);
    await h.jobs.rescanLeaves();
    expect(await codeOf(h, CLOSED_SATURDAY)).toBeNull();

    expect(await data.addSwapWorkday(CLOSED_SATURDAY, 'Làm bù')).toEqual({
      added: expect.objectContaining({ date: CLOSED_SATURDAY, name: 'Làm bù' }) as unknown,
    });
    await data.addSwapWorkday(OPEN_SATURDAY, 'Làm bù');

    expect(await cachedSwapWorkdays(h)).toEqual([
      [CLOSED_SATURDAY, 'Làm bù'],
      [OPEN_SATURDAY, 'Làm bù'],
    ]);
    expect(await codeOf(h, CLOSED_SATURDAY)).toBe('X');
    expect(await codeOf(h, OPEN_SATURDAY)).toBe('X');
    expect(await codeOf(h, OPEN_SATURDAY, 'TNM002')).toBe('Ro');
  });

  test('đổi tên: đọc qua cache thấy tên mới ngay, không tính lại công', async () => {
    const { h, data } = await setup();
    await punched(h, CLOSED_SATURDAY);
    await data.addSwapWorkday(CLOSED_SATURDAY, 'Làm bù');
    expect(await codeOf(h, CLOSED_SATURDAY)).toBe('X');
    await h.repos.attendance.mutate(recordIdOf(CLOSED_SATURDAY, 'TNM001'), (x) => ({ ...x!, dailyCode: 'Z' }));

    expect(await data.renameSwapWorkday(CLOSED_SATURDAY, 'Làm bù Tết')).toEqual(
      expect.objectContaining({ date: CLOSED_SATURDAY, name: 'Làm bù Tết' }),
    );

    expect(await cachedSwapWorkdays(h)).toEqual([[CLOSED_SATURDAY, 'Làm bù Tết']]);
    expect(await codeOf(h, CLOSED_SATURDAY)).toBe('Z');
  });

  test('xóa: đọc qua cache không còn, Thứ 7 của tháng trước đã chốt trở về cuối tuần', async () => {
    const { h, data } = await setup();
    await punched(h, CLOSED_SATURDAY);
    await data.addSwapWorkday(CLOSED_SATURDAY, 'Làm bù');
    expect(await codeOf(h, CLOSED_SATURDAY)).toBe('X');

    expect(await data.deleteSwapWorkday(CLOSED_SATURDAY)).toBe(true);

    expect(await cachedSwapWorkdays(h)).toEqual([]);
    expect(await codeOf(h, CLOSED_SATURDAY)).toBeNull();
  });
});

describe('ghi bị từ chối: không làm mới cache, không tính lại công', () => {
  const OTHER = parseLocalDate('2027-01-02');
  test.each<[string, (data: ReferenceDataWriter) => Promise<unknown>, unknown]>([
    ['thêm Ngày lễ trùng', (d) => d.addHolidays([FAR], 'Lễ'), { clash: 'holiday', dates: [FAR] }],
    ['đổi tên ngày không phải Ngày lễ', (d) => d.renameHolidays([OTHER], 'Lễ'), { missing: [OTHER] }],
    ['xóa ngày không phải Ngày lễ', (d) => d.deleteHolidays([OTHER]), { missing: [OTHER] }],
    ['thêm Ngày làm thay trùng Ngày lễ', (d) => d.addSwapWorkday(FAR, 'Làm bù'), { clash: 'holiday', dates: [FAR] }],
    ['đổi tên ngày không phải Ngày làm thay', (d) => d.renameSwapWorkday(OTHER, 'Làm bù'), null],
    ['xóa ngày không phải Ngày làm thay', (d) => d.deleteSwapWorkday(OTHER), false],
  ])('%s', async (_, write, rejected) => {
    const { h, data } = await setup();
    await punched(h, OPEN_DAY, 'Z');
    // Ghi thẳng repo gốc, không làm mới cache: chỉ lần làm mới cache sau mới thấy.
    h.repos.holidays.seed([{ date: FAR, name: 'Tết Dương lịch' }]);

    expect(await write(data)).toEqual(rejected);

    expect(await cachedHolidays(h)).toEqual([]);
    expect(await codeOf(h, OPEN_DAY)).toBe('Z');
  });
});

describe('DB đã ghi mà làm mới cache hoặc quét lại lỗi: vẫn trả kết quả ghi, ghi log kèm ngày', () => {
  const SATURDAY = parseLocalDate('2027-01-02');
  const failing = () => Promise.reject(new Error('mất kết nối'));
  test.each<[string, 'refreshCache' | 'rescanLeaves', (data: ReferenceDataWriter) => Promise<unknown>, unknown, string]>([
    ['thêm Ngày lễ', 'rescanLeaves', (d) => d.addHolidays([SATURDAY], 'Lễ'), { added: [expect.objectContaining({ date: SATURDAY, name: 'Lễ' })] }, 'Tính lại công sau khi thêm Ngày lễ lỗi'],
    ['đổi tên Ngày lễ', 'refreshCache', (d) => d.renameHolidays([FAR], 'Năm mới'), { renamed: [expect.objectContaining({ date: FAR, name: 'Năm mới' })] }, 'Làm mới cache sau khi đổi tên Ngày lễ lỗi'],
    ['xóa Ngày lễ', 'rescanLeaves', (d) => d.deleteHolidays([FAR]), { deleted: [FAR] }, 'Tính lại công sau khi xóa Ngày lễ lỗi'],
    ['thêm Ngày làm thay', 'rescanLeaves', (d) => d.addSwapWorkday(SATURDAY, 'Làm bù'), { added: expect.objectContaining({ date: SATURDAY, name: 'Làm bù' }) as unknown }, 'Tính lại công sau khi thêm Ngày làm thay lỗi'],
    ['đổi tên Ngày làm thay', 'refreshCache', (d) => d.renameSwapWorkday(SATURDAY, 'Làm bù Tết'), expect.objectContaining({ date: SATURDAY, name: 'Làm bù Tết' }), 'Làm mới cache sau khi đổi tên Ngày làm thay lỗi'],
    ['xóa Ngày làm thay', 'rescanLeaves', (d) => d.deleteSwapWorkday(SATURDAY), true, 'Tính lại công sau khi xóa Ngày làm thay lỗi'],
  ])('%s, %s lỗi', async (what, broken, write, written, message) => {
    const { h } = await setup();
    if (what.startsWith('đổi tên') || what.startsWith('xóa')) {
      h.repos.holidays.seed([{ date: FAR, name: 'Tết Dương lịch' }]);
      h.repos.swapWorkdays.seed([{ date: SATURDAY, name: 'Làm bù' }]);
    }
    const data = createReferenceData({
      ...h.botDeps,
      holidayWriter: h.repos.holidays,
      swapWorkdayWriter: h.repos.swapWorkdays,
      refreshCache: () => h.cache.refresh(),
      [broken]: failing,
    });

    expect(await write(data)).toEqual(written);

    const date = what.endsWith('Ngày lễ') && !what.startsWith('thêm') ? FAR : SATURDAY;
    expect(h.logger.lines.filter((l) => l.startsWith('ERROR'))).toEqual([
      `ERROR ${message} {"dates":["${date}"],"error":"Error: mất kết nối"}`,
    ]);
  });
});
