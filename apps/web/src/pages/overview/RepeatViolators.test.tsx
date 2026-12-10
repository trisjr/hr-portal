// Khối Người vi phạm lặp lại của Overview (#209): chỉ những gì người xem thấy.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

const HEADING = 'Repeat violators this week';

async function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
  return screen.findByRole('region', { name: HEADING });
}

test('tên và số vi phạm theo thứ tự server gửi', async () => {
  const block = await show(
    adminMe,
    overviewDto({
      repeatViolators: [
        { personnelId: 'TNM003', fullName: 'Lê Văn C', count: 3 },
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A', count: 2 },
      ],
    }),
  );
  const rows = within(within(block).getByRole('list', { name: HEADING })).getAllByRole('listitem');
  expect(rows.map((li) => li.textContent)).toEqual(['Lê Văn C3 violations', 'Nguyễn Văn A2 violations']);
});

test('không có ai: một dòng chữ', async () => {
  const block = await show(headMe, overviewDto({ unit: 'Ocean', repeatViolators: [] }));
  expect(within(block).getByText('No repeat violators this week')).toBeInTheDocument();
  expect(within(block).queryByRole('list')).not.toBeInTheDocument();
});

test('không có trường thì không có khối', async () => {
  mockApi({ 'GET /api/me': () => json(adminMe), 'GET /api/overview': () => json(overviewDto()) });
  renderRoute('/tong-quan');
  await screen.findByRole('region', { name: 'Right now' });
  expect(screen.queryByRole('region', { name: HEADING })).not.toBeInTheDocument();
});
