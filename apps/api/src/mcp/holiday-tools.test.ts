// Tool quản lý Ngày lễ và Ngày làm thay qua MCP (ADR 0020, #343). Luật ghi chi tiết đã có test ở `api/holidays.test.ts` và
// `api/swap-workdays.test.ts`; ở đây mỗi loại từ chối một ca để chắc tool dùng đúng luật đó.
import { describe, expect, test } from 'vitest';
import { OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { setupMcpServer } from './testing.js';

const ADMIN = 'tnm020@tenomad.test';
const CEO = 'tnm030@tenomad.test';
const TOOLS = [
  'list_holidays',
  'add_holiday',
  'rename_holiday',
  'delete_holiday',
  'add_swap_workday',
  'rename_swap_workday',
  'delete_swap_workday',
];
const LOG = 'Sửa Ngày lễ qua MCP';

interface ToolResult {
  isError?: boolean;
  content: { text: string }[];
  structuredContent?: Record<string, unknown>;
}

/** Server ngày 07/12/2026 09:00, token quản lý Ngày lễ của `upn` và client của nó. */
async function setup(o: { upn?: string; goLiveDate?: string } = {}) {
  const s = await setupMcpServer({ now: vn('2026-12-07', '09:00'), goLiveDate: o.goLiveDate });
  const { secret, token } = await s.createToken(o.upn ?? ADMIN, { canManageHolidays: true });
  const { client } = await s.connect(secret);
  const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as ToolResult;
  /** Gọi tool phải thành công, trả `structuredContent`. */
  const ok = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await call(name, args);
    if (r.isError) throw new Error(r.content[0]!.text);
    return r.structuredContent!;
  };
  /** Tên tool Ngày lễ mà token thấy. */
  const seen = async (use = secret) => (await (await s.connect(use)).client.listTools()).tools.map((x) => x.name).filter((n) => TOOLS.includes(n));
  const stored = async () => {
    const range = [parseLocalDate('2000-01-01'), parseLocalDate('2099-12-31')] as const;
    const pairs = (l: { date: string; name: string }[]) => l.map((x) => [x.date, x.name]).sort();
    return { holidays: pairs(await s.t.repos.holidays.listInRange(...range)), swaps: pairs(await s.t.repos.swapWorkdays.listInRange(...range)) };
  };
  const logs = () => s.t.logger.lines.filter((l) => l.includes(LOG));
  return { ...s, secret, token, client, call, ok, seen, stored, logs };
}

describe('ai thấy tool Ngày lễ', () => {
  test('token có quyền của Admin, CEO và owner có hồ sơ thấy đủ 7 tool; mọi tool ghi đòi người dùng xác nhận', async () => {
    const s = await setup();
    s.t.repos.employees.update(s.t.employee('TNM001').id, { email: OWNER_EMAIL });
    for (const upn of [ADMIN, CEO, OWNER_EMAIL]) {
      expect(await s.seen((await s.createToken(upn, { canManageHolidays: true })).secret), upn).toEqual(TOOLS);
    }
    const tools = (await s.client.listTools()).tools.filter((x) => TOOLS.includes(x.name));
    expect(tools.filter((x) => x._meta?.['anthropic/requiresUserInteraction'] === true).map((x) => x.name)).toEqual(TOOLS.slice(1));
    expect(tools.filter((x) => x.annotations?.readOnlyHint === true).map((x) => x.name)).toEqual(['list_holidays']);
  });

  test('token của Admin không bật quyền: không thấy tool nào, gọi thẳng bị từ chối và không ghi gì', async () => {
    const s = await setup();
    const { secret } = await s.createToken(ADMIN);
    expect(await s.seen(secret)).toEqual([]);
    const { client } = await s.connect(secret);
    const call = client.callTool({ name: 'add_holiday', arguments: { name: 'Lễ', from: '2027-01-01', to: '2027-01-01' } }).then((r) => {
      if (r.isError) throw new Error('isError');
    });
    await expect(call).rejects.toThrow();
    expect((await s.stored()).holidays).toEqual([]);
  });

  test('chủ thôi là Admin: request kế tiếp mất tool Ngày lễ, tool logwork vẫn còn', async () => {
    const s = await setup();
    expect(await s.seen()).toEqual(TOOLS);
    s.t.repos.employees.update(s.t.employee('TNM020').id, { role: 'Member' });
    expect(await s.seen()).toEqual([]);
    expect((await (await s.connect(s.secret)).client.listTools()).tools.map((x) => x.name)).toContain('add_logwork_entry');
  });
});

describe('Ngày lễ', () => {
  test('thêm một kỳ nhiều ngày, xem, đổi tên, xóa; mỗi lượt ghi một dòng log, không có token', async () => {
    const s = await setup();
    const none = { recomputedDates: [], reexportMonths: [] };
    expect(await s.ok('add_holiday', { name: ' Tết ', from: '2027-02-05', to: '2027-02-07' })).toEqual({
      dates: ['2027-02-05', '2027-02-06', '2027-02-07'],
      ...none,
    });
    expect(await s.ok('list_holidays', { year: 2027 })).toEqual({
      year: 2027,
      today: '2026-12-07',
      editableFrom: '2026-11-01',
      closedMonths: [],
      holidays: ['2027-02-05', '2027-02-06', '2027-02-07'].map((date) => ({ date, name: 'Tết', editable: true })),
      swapWorkdays: [],
    });
    expect(await s.ok('rename_holiday', { dates: ['2027-02-05'], name: 'Giao thừa' })).toEqual({ dates: ['2027-02-05'], ...none });
    expect(await s.ok('delete_holiday', { dates: ['2027-02-06', '2027-02-07'] })).toEqual({ dates: ['2027-02-06', '2027-02-07'], ...none });
    expect((await s.stored()).holidays).toEqual([['2027-02-05', 'Giao thừa']]);

    const logs = s.logs();
    expect(logs).toHaveLength(3);
    for (const [i, tool] of ['add_holiday', 'rename_holiday', 'delete_holiday'].entries()) {
      expect(logs[i]).toContain(`"personnelId":"TNM020","tokenId":"${s.token.id}","tool":"${tool}"`);
      expect(logs[i]).not.toContain(s.secret);
    }
  });

  test('list_holidays không gửi năm thì là năm nay; ngày trước tháng trước không sửa được', async () => {
    const s = await setup();
    s.t.repos.holidays.seed([{ date: parseLocalDate('2026-09-02'), name: 'Quốc khánh' }]);
    expect(await s.ok('list_holidays')).toMatchObject({ year: 2026, holidays: [{ date: '2026-09-02', name: 'Quốc khánh', editable: false }] });
  });

  test('thêm rồi xóa kỳ có ngày đã qua: công tính lại ngay, kết quả chỉ báo các ngày tới hôm nay; đổi tên thì không báo', async () => {
    const s = await setup();
    // Lượt quét đã chạy trước đó, như service sau khi khởi động: lượt sau so với lượt này để biết ngày nào đổi.
    await s.t.jobs.rescanLeaves();
    const D = parseLocalDate('2026-12-04');
    const code = async () => (await s.t.repos.attendance.get(recordIdOf(D, 'TNM001')))?.dailyCode ?? null;
    const period = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'];
    const past = { dates: period, recomputedDates: period.slice(0, 4), reexportMonths: [] };
    expect(await s.ok('add_holiday', { name: 'Nghỉ công ty', from: '2026-12-04', to: '2026-12-08' })).toEqual(past);
    expect(await code()).toBe('L');
    expect(await s.ok('rename_holiday', { dates: ['2026-12-04'], name: 'Nghỉ bù' })).toMatchObject({ recomputedDates: [] });
    expect(await s.ok('delete_holiday', { dates: period })).toEqual(past);
    expect(await code()).not.toBe('L');
  });

  test('tháng trước đã chốt: danh sách báo trước, thêm vào tháng đó thì báo phải xuất lại bảng công', async () => {
    const s = await setup({ goLiveDate: '2026-11-01' });
    expect(await s.ok('list_holidays')).toMatchObject({ editableFrom: '2026-11-01', closedMonths: ['2026-11'] });
    expect(await s.ok('add_holiday', { name: 'Nghỉ công ty', from: '2026-11-20', to: '2026-11-20' })).toEqual({
      dates: ['2026-11-20'],
      recomputedDates: ['2026-11-20'],
      reexportMonths: ['2026-11'],
    });
  });

  test('bị từ chối thì trả câu lỗi đọc được, không ghi gì, không ghi log', async () => {
    const s = await setup();
    s.t.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
    s.t.repos.swapWorkdays.seed([{ date: parseLocalDate('2027-01-09'), name: 'Làm thay' }]);
    const before = await s.stored();
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['add_holiday', { name: 'x', from: '2027-02-30', to: '2027-03-01' }, /YYYY-MM-DD/],
      ['add_holiday', { name: 'x', from: '2027-03-02', to: '2027-03-01' }, /on or after/],
      ['add_holiday', { name: 'x', from: '2027-03-01', to: '2027-04-01' }, /at most 31 days/],
      ['add_holiday', { name: ' ', from: '2027-03-01', to: '2027-03-01' }, /Enter a holiday name/],
      ['add_holiday', { name: 'x', from: '2026-10-31', to: '2026-11-01' }, /can no longer be changed/],
      ['add_holiday', { name: 'x', from: '2026-12-31', to: '2027-01-02' }, /Already a holiday/],
      ['add_holiday', { name: 'x', from: '2027-01-08', to: '2027-01-10' }, /Already a swap workday/],
      ['rename_holiday', { dates: ['2027-01-01', '2027-01-02'], name: 'x' }, /Not a holiday/],
      ['delete_holiday', { dates: ['2027-01-01', '2027-01-02'] }, /Not a holiday/],
      ['delete_holiday', { dates: [] }, /at least one holiday/],
      ['add_swap_workday', { name: 'x', date: '2027-01-11' }, /Saturday or Sunday/],
      ['rename_swap_workday', { name: 'x', date: '2027-01-10' }, /Not a swap workday/],
      ['delete_swap_workday', { date: '2027-01-10' }, /Not a swap workday/],
    ];
    for (const [tool, args, message] of cases) {
      const r = await s.call(tool, args);
      expect(r.isError, `${tool} ${JSON.stringify(args)}`).toBe(true);
      expect(r.content[0]!.text).toMatch(message);
    }
    expect(await s.stored()).toEqual(before);
    expect(s.logs()).toEqual([]);
  });

  test('tính vào hạn mức 30 lượt ghi mỗi phút của token; lượt vượt không ghi gì', async () => {
    const s = await setup();
    for (let i = 0; i < 30; i++) await s.call('delete_holiday', { dates: [] });
    const r = await s.call('add_holiday', { name: 'Lễ', from: '2027-01-01', to: '2027-01-01' });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toMatch(/Too many write calls/);
    expect((await s.stored()).holidays).toEqual([]);
  });
});

test('Ngày làm thay: thêm vào Thứ 7 đã qua, xem, đổi tên, xóa', async () => {
  const s = await setup();
  const past = { dates: ['2026-12-05'], recomputedDates: ['2026-12-05'], reexportMonths: [] };
  expect(await s.ok('add_swap_workday', { date: '2026-12-05', name: 'Làm thay 02/01' })).toEqual(past);
  expect(await s.ok('list_holidays')).toMatchObject({ holidays: [], swapWorkdays: [{ date: '2026-12-05', name: 'Làm thay 02/01', editable: true }] });
  expect(await s.ok('rename_swap_workday', { date: '2026-12-05', name: 'Làm bù lễ' })).toEqual({ dates: ['2026-12-05'], recomputedDates: [], reexportMonths: [] });
  expect((await s.stored()).swaps).toEqual([['2026-12-05', 'Làm bù lễ']]);
  expect(await s.ok('delete_swap_workday', { date: '2026-12-05' })).toEqual(past);
  expect((await s.stored()).swaps).toEqual([]);
  expect(s.logs()).toHaveLength(3);
});
