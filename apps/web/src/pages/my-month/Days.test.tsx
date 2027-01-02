// Khối các ngày của trang My month (#377): nhóm theo tuần, mã, phút và 4 mốc, ở điện thoại và desktop.
import type { MyMonthDayDto } from '@hr-portal/contract';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { json, liveEvents, mockApi, renderRoute } from '@/test-utils';
import { memberMe } from '@/testing/me';
import { dayDto, decision, myMonthDto, NO_PUNCH, punch } from './testing';

afterEach(() => vi.unstubAllGlobals());

const main = () => within(screen.getByRole('main'));

async function renderDays(...days: MyMonthDayDto[]) {
  mockApi({ 'GET /api/me': () => json(memberMe), 'GET /api/my-month/2026-12': () => json(myMonthDto({ days })) });
  renderRoute('/cong-cua-toi?month=2026-12');
  await vi.waitFor(() => expect(main().queryByRole('status')).not.toBeInTheDocument());
}

/** Màn rộng từ 64rem; các truy vấn khác (điện thoại, theme tối) vẫn không khớp. */
function onDesktop() {
  const original = window.matchMedia.bind(window);
  vi.stubGlobal('matchMedia', (query: string) => ({ ...original(query), matches: query === '(min-width: 64rem)' }));
}

/** Các dòng kết quả đang hiện của ngày `date`. */
const decisionsOn = (date: string) =>
  within(main().getByRole('list', { name: `Admin decisions on ${date}` })).getAllByRole('listitem').map((li) => li.textContent?.replace(/\s+/g, ' ').trim());

const MON = '2026-12-07';
/** Muộn 20 phút được Ân hạn, Làm bù thiếu 3 phút; Out sáng có ghi chú, In chiều chấm hộ. */
const MIXED = dayDto(MON, {
  morning: { lateMinutes: 20, in: punch(MON, '08:20'), out: punch(MON, '11:40', { note: 'Đón con' }), earlyMinutes: 20 },
  afternoon: { in: punch(MON, '13:30', { proxyPunch: true }), out: punch(MON, '17:47') },
  shortfallMinutes: 23,
});
/** Cả ngày chưa có mã, chưa có mốc. */
const PENDING = dayDto('2026-12-08', { morning: { code: 'Pending', in: NO_PUNCH, out: NO_PUNCH }, afternoon: { code: 'Pending', in: NO_PUNCH, out: NO_PUNCH } });

test('tháng không có công: trạng thái rỗng, không phải lỗi', async () => {
  await renderDays();
  expect(main().getByText('No attendance in December 2026')).toBeInTheDocument();
  expect(main().queryByRole('alert')).not.toBeInTheDocument();
});

describe('điện thoại', () => {
  const row = (name: RegExp) => main().getByRole('button', { name });

  test('mới nhất trước, nhóm theo tuần', async () => {
    await renderDays(dayDto('2026-12-08'), dayDto(MON), dayDto('2026-12-04'));
    expect(main().getAllByRole('heading', { level: 2, name: /^W\d/ }).map((h) => h.textContent)).toEqual(['W50 · 07/12 – 13/12', 'W49 · 30/11 – 06/12']);
    const week = (name: string) => within(main().getByRole('region', { name }));
    expect(week('W50 · 07/12 – 13/12').getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('Tue 08/12'), expect.stringContaining('Mon 07/12')]);
    expect(week('W49 · 30/11 – 06/12').getAllByRole('button')).toHaveLength(1);
  });

  test('dòng ngày có mã từng ca; ca chưa có mã ghi Pending', async () => {
    await renderDays(PENDING, dayDto(MON, { morning: { code: 'Ro' }, afternoon: { code: 'X' } }));
    expect(row(/Tue 08\/12/)).toHaveAccessibleName('Tue 08/12 Morning Pending Afternoon Pending');
    expect(row(/Mon 07\/12/)).toHaveAccessibleName('Mon 07/12 Morning Ro Afternoon X');
  });

  test('phút muộn và về sớm nằm ở ca của nó; số phút tính chỉ hiện khi khác tổng', async () => {
    await renderDays(
      dayDto('2026-12-09', { morning: { lateMinutes: 16 }, shortfallMinutes: 16 }),
      dayDto('2026-12-08', { morning: { code: 'Ro', lateMinutes: 40 }, afternoon: { earlyMinutes: 30 }, shortfallMinutes: 30 }),
      dayDto(MON, { morning: { lateMinutes: 20 }, shortfallMinutes: 0 }),
      dayDto('2026-12-04'),
    );
    expect(row(/Wed 09\/12/)).toHaveAccessibleName('Wed 09/12 Morning X 16 min late Afternoon X');
    expect(row(/Tue 08\/12/)).toHaveAccessibleName('Tue 08/12 Morning Ro 40 min late Afternoon X 30 min early 30 min counted');
    expect(row(/Mon 07\/12/)).toHaveAccessibleName('Mon 07/12 Morning X 20 min late Afternoon X 0 min counted');
    expect(row(/Fri 04\/12/)).toHaveAccessibleName('Fri 04/12 Morning X Afternoon X');
  });

  test('bấm dòng mở 4 mốc kèm dấu Admin ghi và ghi chú, bấm lại thì gập', async () => {
    await renderDays(MIXED, dayDto('2026-12-04'));
    expect(main().queryByText('08:20')).not.toBeInTheDocument();
    expect(row(/Mon 07\/12/)).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(row(/Mon 07\/12/));
    expect(row(/Mon 07\/12/)).toHaveAttribute('aria-expanded', 'true');
    const slots = within(main().getByRole('list', { name: 'Punches on Mon 07/12' })).getAllByRole('listitem');
    expect(slots.map((li) => li.textContent)).toEqual([
      'Morning In08:20',
      'Morning Out11:40Note: Đón con',
      'Afternoon In13:30Recorded by Admin',
      'Afternoon Out17:47',
    ]);

    fireEvent.click(row(/Mon 07\/12/));
    expect(main().queryByText('08:20')).not.toBeInTheDocument();
  });

  test.each([
    ['Morning Waiting for Admin Grace request', decision('GRACE_WAITING', 'MORNING')],
    ['Morning Grace approved', decision('GRACE_APPROVED', 'MORNING')],
    ['Afternoon Grace rejected', decision('GRACE_REJECTED', 'AFTERNOON')],
    ['Afternoon Grace rejected Note from Admin: Báo trước nhé', decision('GRACE_REJECTED', 'AFTERNOON', 'Báo trước nhé')],
    ['Morning Leave (P)', decision('LEAVE_P', 'MORNING')],
    ['Full day Unpaid leave (KL)', decision('LEAVE_KL')],
    ['Full day Unexcused absence', decision('ABSENT_UNEXCUSED')],
    ['Morning Time-rule breach', decision('TIME_RULE_BREACH', 'MORNING')],
    ['Full day Missing logwork Rejected by Admin', decision('NO_LOGWORK')],
  ])('mở ngày thấy điều Admin đã quyết: %s', async (text, d) => {
    await renderDays(dayDto(MON, { decisions: [d] }));
    fireEvent.click(row(/Mon 07\/12/));
    expect(decisionsOn('Mon 07/12')).toEqual([text]);
  });

  test('ngày có điều Admin đã quyết được đánh dấu khi chưa mở; ngày không có thì không thêm gì', async () => {
    await renderDays(dayDto('2026-12-08', { decisions: [decision('GRACE_APPROVED', 'MORNING'), decision('NO_LOGWORK')] }), dayDto(MON));
    expect(row(/Tue 08\/12/)).toHaveAccessibleName('Tue 08/12 Grace approved, Missing logwork Morning X Afternoon X');
    expect(row(/Mon 07\/12/)).toHaveAccessibleName('Mon 07/12 Morning X Afternoon X');
    fireEvent.click(row(/Mon 07\/12/));
    expect(main().queryByRole('list', { name: /Admin decisions/ })).not.toBeInTheDocument();
  });

  test('Admin quyết rồi mở lại trong lúc trang đang mở: kết quả đổi theo, ngày vẫn mở', async () => {
    const results = [decision('GRACE_WAITING', 'MORNING'), decision('GRACE_REJECTED', 'MORNING', 'Chưa rõ lý do'), decision('GRACE_WAITING', 'MORNING')];
    let calls = 0;
    mockApi({
      'GET /api/me': () => json(memberMe),
      'GET /api/my-month/2026-12': () => json(myMonthDto({ days: [dayDto(MON, { decisions: [results[calls++]!] })] })),
    });
    renderRoute('/cong-cua-toi?month=2026-12');
    fireEvent.click(await screen.findByRole('button', { name: /Mon 07\/12/ }));
    expect(decisionsOn('Mon 07/12')).toEqual(['Morning Waiting for Admin Grace request']);
    act(() => {
      liveEvents().open();
      liveEvents().emit('today');
    });
    await vi.waitFor(() => expect(decisionsOn('Mon 07/12')).toEqual(['Morning Grace rejected Note from Admin: Chưa rõ lý do']));
    act(() => liveEvents().emit('today'));
    await vi.waitFor(() => expect(decisionsOn('Mon 07/12')).toEqual(['Morning Waiting for Admin Grace request']));
  });
});

describe('desktop', () => {
  const row = (name: string) => within(main().getByRole('rowheader', { name }).closest('tr') as HTMLElement);

  test('4 mốc, mã và phút có sẵn trên dòng, không có gì phải bấm mở', async () => {
    onDesktop();
    await renderDays(PENDING, MIXED);
    expect(main().getByRole('rowheader', { name: 'W50 · 07/12 – 13/12' })).toBeInTheDocument();
    expect(row('Mon 07/12').getAllByRole('cell').map((td) => td.textContent)).toEqual([
      '08:2020 min late',
      '11:4020 min earlyNote: Đón con',
      'X',
      '13:30Recorded by Admin',
      '17:47',
      'X',
      '23 min',
    ]);
    expect(row('Tue 08/12').getAllByRole('cell').map((td) => td.textContent)).toEqual(['—', '—', 'Pending', '—', '—', 'Pending', '']);
    expect(main().queryByRole('button', { name: /07\/12/ })).not.toBeInTheDocument();
  });

  test('điều Admin đã quyết có sẵn dưới dòng ngày, không phải bấm mở; ngày không có thì không có gì', async () => {
    onDesktop();
    await renderDays(dayDto('2026-12-08', { decisions: [decision('GRACE_REJECTED', 'AFTERNOON', 'Báo trước 8 giờ nhé')] }), dayDto(MON));
    expect(decisionsOn('Tue 08/12')).toEqual(['Afternoon Grace rejected Note from Admin: Báo trước 8 giờ nhé']);
    expect(main().queryByRole('list', { name: 'Admin decisions on Mon 07/12' })).not.toBeInTheDocument();
  });

  test('ngày không muộn, không về sớm: không có số phút nào', async () => {
    onDesktop();
    await renderDays(dayDto(MON));
    expect(row('Mon 07/12').queryByText(/min/)).not.toBeInTheDocument();
  });
});
