// Khối "Operational health" của Overview (#206): chỉ những gì người xem thấy và bấm được.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, ownerMe } from '@/testing/me';
import { overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

const HEALTHY = { notificationFailures: [], dataErrors: [] };

async function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
  await screen.findByRole('region', { name: 'Right now' });
}

const block = () => screen.getByRole('region', { name: 'Operational health' });

test('không có lỗi: một dòng OK, không có link', async () => {
  await show(adminMe, overviewDto({ health: HEALTHY }));
  expect(within(block()).getByText('Notifications and data OK')).toBeInTheDocument();
  expect(within(block()).queryByRole('alert')).not.toBeInTheDocument();
  expect(within(block()).queryByRole('link')).not.toBeInTheDocument();
});

test('thông báo gửi lỗi: cảnh báo với người nhận, loại, lỗi và link sang báo cáo ngày hôm nay', async () => {
  await show(
    adminMe,
    overviewDto({
      health: {
        notificationFailures: [
          { recipient: 'a@x.vn', type: 'Check-in', error: 'Recipient not found' },
          { recipient: 'b@x.vn', type: 'Report', error: null },
        ],
        dataErrors: [],
      },
    }),
  );
  const warning = within(block()).getByRole('alert');
  const list = within(warning).getByRole('list', { name: 'Failed notifications' });
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'a@x.vn · Check-in · Recipient not found',
    'b@x.vn · Report · Not sent after 15 minutes',
  ]);
  expect(within(warning).queryByRole('list', { name: 'Data errors' })).not.toBeInTheDocument();
  expect(within(warning).getByRole('link', { name: 'Daily report' })).toHaveAttribute('href', '/bao-cao/ngay/2026-12-09');
});

test('lỗi dữ liệu: cảnh báo kèm từng lỗi; owner cũng thấy khối và link', async () => {
  await show(ownerMe, overviewDto({ health: { notificationFailures: [], dataErrors: ['Unit Pixel has 2 active Head(s) (requires exactly 1)'] } }));
  const warning = within(block()).getByRole('alert');
  const list = within(warning).getByRole('list', { name: 'Data errors' });
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Unit Pixel has 2 active Head(s) (requires exactly 1)']);
  expect(within(warning).getByRole('link', { name: 'Daily report' })).toHaveAttribute('href', '/bao-cao/ngay/2026-12-09');
});

test('Head không có khối', async () => {
  await show(headMe, overviewDto({ unit: 'Ocean' }));
  expect(screen.queryByRole('region', { name: 'Operational health' })).not.toBeInTheDocument();
});
