// Khối "Unit comparison" của Overview (#208): chỉ những gì người xem thấy.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, ownerMe } from '@/testing/me';
import { overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

const comparison: OverviewDto['unitComparison'] = {
  units: [
    { unit: 'Ocean', attendance: { value: 1, display: '100.0%' }, onTime: { value: 0.9, display: '90.0%' } },
    { unit: 'Pixel', attendance: { value: 8 / 13, display: '61.5%' }, onTime: { value: 0.875, display: '87.5%' } },
    { unit: 'Mountain', attendance: { value: null, display: '—' }, onTime: { value: null, display: '—' } },
  ],
};

function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
}

test('Admin thấy mỗi Unit một dòng theo thứ tự server, kèm Attendance và On-time của tuần này', async () => {
  show(adminMe, overviewDto({ unitComparison: comparison }));
  const block = await screen.findByRole('region', { name: 'Unit comparison' });
  expect(within(block).getByText('This week so far')).toBeInTheDocument();
  const rows = within(block).getAllByRole('row');
  expect(rows.map((row) => Array.from(row.children, (c) => c.textContent))).toEqual([
    ['Unit', 'Attendance', 'On-time'],
    ['Ocean', '100.0%', '90.0%'],
    ['Pixel', '61.5%', '87.5%'],
    ['Mountain', '—', '—'],
  ]);
});

test('owner không có hồ sơ cũng thấy khối', async () => {
  show(ownerMe, overviewDto({ unitComparison: comparison }));
  expect(await screen.findByRole('region', { name: 'Unit comparison' })).toBeInTheDocument();
});

test('Head không có khối', async () => {
  show(headMe, overviewDto({ unit: 'Ocean' }));
  await screen.findByRole('region', { name: 'Right now' });
  expect(screen.queryByRole('region', { name: 'Unit comparison' })).not.toBeInTheDocument();
});
