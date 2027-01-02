// Khối tóm tắt tháng của trang My month (#378): công, mã khác, ca chờ, phút thiếu hụt, công bị trừ và Ân hạn tuần này.
import type { MyMonthDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { memberMe } from '@/testing/me';
import { myMonthDto, summaryDto } from './testing';

afterEach(() => vi.unstubAllGlobals());

async function renderMonth(over: Partial<MyMonthDto>) {
  mockApi({ 'GET /api/me': () => json(memberMe), 'GET /api/my-month/2026-12': () => json(myMonthDto(over)) });
  renderRoute('/cong-cua-toi?month=2026-12');
  await vi.waitFor(() => expect(within(screen.getByRole('main')).queryByRole('status')).not.toBeInTheDocument());
}

const summary = () => within(screen.getByRole('region', { name: 'Month summary' }));

/** Số và các dòng chi tiết của ô có tên `label`. */
const figure = (label: string) =>
  within(summary().getByText(label).closest('div')!)
    .getAllByRole('definition')
    .map((d) => d.textContent);

test('số công là X, chỉ kèm các mã khác 0 và số ca chờ', async () => {
  await renderMonth({ summary: summaryDto({ workdays: { X: 12.5, P: 1, 'Ô': 0, KL: 0, L: 1, Ro: 0.5 }, pendingShifts: 3 }) });
  expect(figure('Days worked')[0]).toBe('12.5 3 pending shifts');
  const codes = within(summary().getByRole('list', { name: 'Other codes' })).getAllByRole('listitem');
  expect(codes.map((li) => li.textContent)).toEqual(['P 1', 'L 1', 'Ro 0.5']);
});

test('phút thiếu hụt kèm số phút tới bậc sau; công bị trừ đứng riêng và nói rõ chưa trừ vào số công', async () => {
  await renderMonth({
    summary: summaryDto({ workdays: { ...summaryDto().workdays, X: 20 }, monthlyShortfall: 66, monthlyDeduction: 0.25, minutesToNextDeduction: 114 }),
  });
  expect(figure('Minutes counted')).toEqual(['66', '114 min left until the next deduction']);
  expect(figure('Days deducted')).toEqual(['0.25', 'Not taken off days worked']);
  // Không có ca chờ hay mã khác thì ô số công chỉ có con số.
  expect(figure('Days worked')).toEqual(['20']);
});

test('chưa có công nào: các số là 0, không bị trừ', async () => {
  await renderMonth({ summary: summaryDto({ workdays: { ...summaryDto().workdays, X: 0 } }), days: [] });
  expect(figure('Days worked')).toEqual(['0']);
  expect(figure('Minutes counted')).toEqual(['0', '60 min left until the next deduction']);
  expect(figure('Days deducted')).toEqual(['0']);
});

test('tháng chưa chốt ghi là tạm tính, tới lúc nào', async () => {
  await renderMonth({ closed: false });
  expect(summary().getByText('Provisional')).toBeInTheDocument();
  expect(summary().getByText('Can change until 01/01/2027 10:30')).toBeInTheDocument();
});

test('tháng đã chốt: không tạm tính, không có số phút tới bậc sau, không có Ân hạn', async () => {
  await renderMonth({ closed: true, summary: summaryDto({ monthlyShortfall: 66, monthlyDeduction: 0.25, minutesToNextDeduction: null, weeklyGrace: null }) });
  expect(summary().queryByText('Provisional')).not.toBeInTheDocument();
  expect(summary().queryByText(/Can change until/)).not.toBeInTheDocument();
  expect(figure('Minutes counted')).toEqual(['66']);
  expect(figure('Days deducted')[0]).toBe('0.25');
  expect(summary().queryByText('Grace this week')).not.toBeInTheDocument();
});

test.each([
  ['AVAILABLE', 'Available'],
  ['WAITING', 'Waiting for Admin'],
  ['USED', 'Used'],
] as const)('Ân hạn tuần này %s ghi bằng chữ "%s"', async (weeklyGrace, text) => {
  await renderMonth({ summary: summaryDto({ weeklyGrace }) });
  expect(figure('Grace this week')[0]).toBe(text);
});

test('bảng công không có dòng của người xem: không có khối tóm tắt', async () => {
  await renderMonth({ summary: null, days: [] });
  expect(screen.getByText('No attendance in December 2026')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Month summary' })).not.toBeInTheDocument();
});
