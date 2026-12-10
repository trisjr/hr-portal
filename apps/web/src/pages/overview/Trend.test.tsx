// Khối "5-day trend" của Overview (#207): chỉ những gì người xem thấy.
import type { MeDto, OverviewDto, OverviewTrendDto, ReportFigureDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

const DAYS = ['07/12/2026', '08/12/2026', '09/12/2026', '10/12/2026', '11/12/2026'];

/** Figure như ô tỷ lệ của báo cáo ngày: 5 ngày, cũ trước, điểm cuối là hôm nay. */
function rate(displays: string[]): ReportFigureDto {
  const points = displays.map((display, i) => ({ label: DAYS[i]!, value: display === '—' ? null : parseFloat(display) / 100, display }));
  const today = points.at(-1)!;
  const prev = points.at(-2)!;
  return {
    value: today.value,
    max: 1,
    ...(prev.value === null ? {} : { compare: { label: 'Prev. day', value: prev.value, display: prev.display } }),
    trend: points,
  };
}

const companyTrend = (openShifts = 8): OverviewTrendDto => ({
  onTime: rate(['75.0%', '75.0%', '100.0%', '75.0%', '66.7%']),
  attendance: { figure: rate(['80.0%', '85.0%', '90.0%', '95.0%', '92.5%']), openShifts },
});

async function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
  return screen.findByRole('region', { name: '5-day trend' });
}

/** Ô có nhãn `label` của khối. */
const cell = (block: HTMLElement, label: string) => within(block).getByText(label, { selector: 'dt' }).parentElement!;

test('Admin thấy On-time và Attendance hôm nay, so hôm trước và xu hướng 5 ngày', async () => {
  const block = await show(adminMe, overviewDto({ trend: companyTrend() }));
  const onTime = cell(block, 'On-time');
  expect(onTime).toHaveTextContent('66.7%');
  expect(onTime).toHaveTextContent('Prev. day 75.0%');
  expect(onTime).toHaveTextContent(
    'Trend: 07/12/2026 75.0%, 08/12/2026 75.0%, 09/12/2026 100.0%, 10/12/2026 75.0%, 11/12/2026 66.7%',
  );
  expect(cell(block, 'Attendance')).toHaveTextContent('92.5%');
});

test('còn Ca đang mở thì ghi số ca chưa tính vào Attendance', async () => {
  const block = await show(adminMe, overviewDto({ trend: companyTrend(8) }));
  expect(cell(block, 'Attendance')).toHaveTextContent('8 open shifts not counted yet');
});

test('hết Ca đang mở thì không ghi', async () => {
  const block = await show(adminMe, overviewDto({ trend: companyTrend(0) }));
  expect(within(block).queryByText(/open shift/)).not.toBeInTheDocument();
});

test('Head chỉ thấy On-time của Unit mình', async () => {
  const block = await show(headMe, overviewDto({ unit: 'Ocean', trend: { onTime: rate(['100.0%', '75.0%', '100.0%', '100.0%', '66.7%']) } }));
  expect(cell(block, 'On-time')).toHaveTextContent('66.7%');
  expect(within(block).queryByText('Attendance')).not.toBeInTheDocument();
});

test('hôm nay chưa có số (mẫu số 0) thì hiện —', async () => {
  const block = await show(adminMe, overviewDto({ trend: { ...companyTrend(), onTime: rate(['75.0%', '75.0%', '100.0%', '75.0%', '—']) } }));
  expect(within(cell(block, 'On-time')).getByText('—')).toBeInTheDocument();
});

test('không có trường trend thì không có khối', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/overview': () => json(overviewDto()) });
  renderRoute('/tong-quan');
  await screen.findByRole('region', { name: 'Right now' });
  expect(screen.queryByRole('region', { name: '5-day trend' })).not.toBeInTheDocument();
});
