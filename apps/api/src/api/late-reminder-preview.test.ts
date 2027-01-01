// Xem trước Mail nhắc đi muộn (#336): `GET /api/admin/late-reminders/:month/:personnelId/preview`.
import type { LateReminderPreviewDto } from '@hr-portal/contract';
import { describe, expect, test } from 'vitest';
import { emptyRecord } from '../bot/punches.js';
import { newRequest, vn } from '../bot/testing/fixtures.js';
import { createHarness, type HarnessOptions } from '../jobs/testing/harness.js';
import type { RequestStatus } from '../shared/model/request.js';
import { newEmployee, SHIFTS, unitOf } from '../shared/testing/fixtures.js';
import { parseLocalDate, parseLocalTime } from '../shared/time.js';
import { sessionCookie } from '../site/testing.js';
import { createApi } from './app.js';

const ADMIN = 'tnm020@tenomad.test';
const ocean = unitOf('Ocean');

/** TNM101 thuộc Unit Ocean (Head là TNM110), TNM102 không có Unit. */
const PEOPLE = [
  newEmployee({ personnelId: 'TNM020', role: 'Admin', attendanceRequired: false }),
  newEmployee({ personnelId: 'TNM030', role: 'CEO', attendanceRequired: false }),
  newEmployee({ personnelId: 'TNM101', unit: ocean, fullName: 'Nguyễn Văn A' }),
  newEmployee({ personnelId: 'TNM102', fullName: 'Trần Thị B' }),
  newEmployee({ personnelId: 'TNM110', role: 'Head', unit: ocean, fullName: 'Trưởng Ocean' }),
];

async function setup(options: Partial<HarnessOptions> = {}) {
  const h = createHarness({ now: vn('2026-12-30', '10:00'), employees: PEOPLE, ...options });
  await h.cache.refresh();
  const app = createApi(h.siteDeps);
  const get = async (personnelId = 'TNM101', month = '2026-12', upn = ADMIN) =>
    app.request(`/api/admin/late-reminders/${month}/${personnelId}/preview`, { headers: { Cookie: await sessionCookie(h.siteDeps, upn) } });
  return {
    h,
    get,
    mail: async (personnelId?: string, month?: string) => (await (await get(personnelId, month)).json()) as LateReminderPreviewDto,
    /** Đặt sẵn giờ In (giờ VN) của một người một ngày. */
    late: async (personnelId: string, date: string, times: { inMorning?: string; inAfternoon?: string }) => {
      const base = emptyRecord(h.employee(personnelId), parseLocalDate(date));
      const patch = Object.fromEntries(Object.entries(times).map(([slot, time]) => [slot, vn(date, time)]));
      await h.repos.attendance.mutate(base.recordId, () => ({ ...base, ...patch }));
    },
  };
}

/** Chữ người nhận đọc được: bỏ `head`, bỏ thẻ, gộp khoảng trắng. Ký tự đã escape giữ nguyên. */
const text = (html: string) =>
  html
    .replace(/<head>[\s\S]*<\/head>/, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Bảng đi muộn, mỗi dòng là chữ của từng ô, kể cả dòng tiêu đề. */
const rows = (html: string) =>
  html
    .split('<tr')
    .map((tr) => [...tr.matchAll(/<t[dh][^>]*class="cell"[^>]*>([\s\S]*?)<\/t[dh]>/g)].map((m) => text(m[1]!)))
    .filter((cells) => cells.length > 0);

test('người nhận, CC, tiêu đề, lời chào và mọi lần đi muộn của đúng người đó', async () => {
  const s = await setup();
  await s.late('TNM101', '2026-12-08', { inMorning: '08:22', inAfternoon: '13:35' });
  await s.late('TNM101', '2026-12-09', { inAfternoon: '14:17' });
  await s.late('TNM102', '2026-12-10', { inMorning: '08:41' });

  const mail = await s.mail();

  expect(mail.to).toEqual({ fullName: 'Nguyễn Văn A', email: 'tnm101@tenomad.test' });
  expect(mail.cc).toEqual([{ fullName: 'Trưởng Ocean', email: 'tnm110@tenomad.test' }]);
  expect(mail.subject).toBe('TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG 12/2026 | Notification - Tenomad Co., Ltd');
  expect(mail.html).toMatch(/<h1[^>]*>TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG 12\/2026<\/h1>/);
  expect(text(mail.html)).toContain('Thân gửi Nguyễn Văn A,');
  expect(rows(mail.html)).toEqual([
    ['Ngày', 'Ca', 'Check-in', 'Muộn', 'Trạng thái'],
    ['08/12/2026', 'Sáng', '08:22', '22 phút', ''],
    ['08/12/2026', 'Chiều', '13:35', '5 phút', ''],
    ['09/12/2026', 'Chiều', '14:17', '47 phút', ''],
  ]);
  for (const other of ['TNM101', 'Ocean', 'Trần Thị B', '08:41', '10/12/2026']) expect(mail.html).not.toContain(other);
});

test('không có Unit: không có CC', async () => {
  const s = await setup();
  await s.late('TNM102', '2026-12-08', { inMorning: '08:22' });
  expect((await s.mail('TNM102')).cc).toEqual([]);
});

describe('nội dung theo tháng và ngày gửi', () => {
  const INTRO =
    'Căn cứ quy định về thời giờ làm việc và Nội quy lao động của Công ty, Tenomad gửi bạn thông tin tổng hợp các lượt check-in muộn trong tháng';

  test.each([
    ['giữa tháng', '2026-12-30', `${INTRO} 12/2026 (tính đến 30/12/2026):`],
    ['ngày cuối tháng', '2026-12-31', `${INTRO} 12/2026 (tính đến 31/12/2026):`],
    ['tháng đã hết', '2027-01-01', `${INTRO} 12/2026:`],
  ])('%s', async (_name, today, intro) => {
    const s = await setup({ now: vn(today, '06:00') });
    await s.late('TNM101', '2026-12-08', { inMorning: '08:22' });
    expect(text((await s.mail()).html)).toContain(intro);
  });

  test.each([
    ['ngày mai', '2026-12-30', '31/12/2026'],
    ['qua Ngày lễ rồi cuối tuần', '2026-12-31', '04/01/2027'],
    ['Thứ 7 là Ngày làm thay', '2026-12-18', '19/12/2026'],
    ['qua cuối tuần', '2026-12-25', '28/12/2026'],
  ])('hạn phản hồi 17:00 ngày làm việc liền sau ngày gửi: %s', async (_name, today, deadline) => {
    const s = await setup({ now: vn(today, '06:00') });
    s.h.repos.holidays.seed([{ date: parseLocalDate('2027-01-01'), name: 'Tết Dương lịch' }]);
    s.h.repos.swapWorkdays.seed([{ date: parseLocalDate('2026-12-19'), name: 'Làm thay' }]);
    await s.h.cache.refresh();
    await s.late('TNM101', '2026-12-08', { inMorning: '08:22' });
    expect(text((await s.mail()).html)).toContain(
      `Nếu có sai sót hoặc cần đối soát dữ liệu, vui lòng phản hồi email này trước 17:00 ngày ${deadline} để HR kiểm tra và hỗ trợ. Trân trọng,`,
    );
  });
});

test('lưu ý: giờ bắt đầu hai ca theo cấu hình, cách xin ân hạn và cách dùng dữ liệu', async () => {
  const shifts = {
    ...SHIFTS,
    morning: { start: parseLocalTime('08:30'), end: parseLocalTime('12:00') },
    afternoon: { start: parseLocalTime('13:00'), end: parseLocalTime('17:00') },
  };
  const s = await setup({ shifts });
  await s.late('TNM101', '2026-12-08', { inMorning: '08:52' });
  const { html } = await s.mail();
  const notes = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
  expect(notes).toEqual([
    'Khung giờ bắt đầu làm việc: 08:30 (ca sáng) và 13:00 (ca chiều).',
    'Nếu trễ dưới 30 phút và có lý do, bạn nhập lý do ngay khi check-in để xin ân hạn (tối đa 1 lần/tuần). Trường hợp khác, vui lòng báo HR.',
    'Dữ liệu check-in là căn cứ theo dõi việc tuân thủ thời giờ làm việc, đồng thời phục vụ xem xét xử lý các trường hợp vi phạm theo Nội quy lao động của Công ty.',
  ]);
  expect(html).not.toMatch(/giải trình/i);
  expect(html).not.toContain('trên 15 phút');
});

test('trạng thái: ân hạn đã duyệt, đang chờ; bị từ chối hoặc không có đơn thì để trống', async () => {
  const s = await setup();
  const statuses: [string, RequestStatus | null][] = [
    ['2026-12-08', 'ACCEPTED'],
    ['2026-12-15', 'OPEN'],
    ['2026-12-22', 'REJECTED'],
    ['2026-12-29', null],
  ];
  for (const [date, status] of statuses) {
    await s.late('TNM101', date, { inMorning: '08:20' });
    if (status === null) continue;
    await s.h.repos.requests.create(
      newRequest({ type: 'LATE_GRACE', personnelId: 'TNM101', workDate: parseLocalDate(date), shift: 'MORNING', status }),
    );
  }
  expect(rows((await s.mail()).html).slice(1).map((r) => [r[0], r[4]])).toEqual([
    ['08/12/2026', 'Đã duyệt ân hạn'],
    ['15/12/2026', 'Chờ duyệt ân hạn'],
    ['22/12/2026', ''],
    ['29/12/2026', ''],
  ]);
});

test('ký tự HTML trong tên được escape', async () => {
  const s = await setup({
    employees: [PEOPLE[0]!, newEmployee({ personnelId: 'TNM101', fullName: `<img src=x onerror="alert('A')"> & B` })],
  });
  await s.late('TNM101', '2026-12-08', { inMorning: '08:22' });
  const { html } = await s.mail();
  expect(html).toContain('Thân gửi &lt;img src=x onerror=&quot;alert(&#39;A&#39;)&quot;&gt; &amp; B,');
  expect(html).not.toContain('<img');
});

describe('không có bản xem trước', () => {
  test('không có ca nào quá khung đúng giờ trong tháng: 404 kèm lý do', async () => {
    const s = await setup();
    await s.late('TNM101', '2026-12-08', { inMorning: '08:15' });
    const res = await s.get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Nguyễn Văn A has no shift more than 15 minutes late in 12/2026.' });
  });

  test('đã nghỉ hoặc không phải chấm công: 404 kèm lý do, dù có ca đi muộn', async () => {
    const s = await setup({
      employees: [
        PEOPLE[0]!,
        newEmployee({ personnelId: 'TNM103', active: false, endDate: parseLocalDate('2026-12-20') }),
        newEmployee({ personnelId: 'TNM104', attendanceRequired: false }),
      ],
    });
    for (const id of ['TNM103', 'TNM104']) {
      await s.late(id, '2026-12-08', { inMorning: '08:40' });
      const res = await s.get(id);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Late reminders only go to active employees who must check in.' });
    }
  });

  test('mã nhân viên không có thật: 404', async () => {
    const res = await (await setup()).get('TNM999');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Employee not found.' });
  });

  test('tháng sai dạng: 400', async () => {
    expect((await (await setup()).get('TNM101', '2026-13')).status).toBe(400);
  });

  test.each(['tnm101@tenomad.test', 'tnm110@tenomad.test'])('Member và Head (%s): 403', async (upn) => {
    const s = await setup();
    await s.late('TNM101', '2026-12-08', { inMorning: '08:22' });
    expect((await s.get('TNM101', '2026-12', upn)).status).toBe(403);
  });

  test('CEO xem được như Admin', async () => {
    const s = await setup();
    await s.late('TNM101', '2026-12-08', { inMorning: '08:22' });
    expect((await s.get('TNM101', '2026-12', 'tnm030@tenomad.test')).status).toBe(200);
  });
});
