// Khối "No logwork yet" của Overview (#210): Head thấy ai chưa logwork từ 15:00.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe } from '@/testing/me';
import { overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
}

test('Head thấy tên người chưa có dòng logwork nào hôm nay', async () => {
  show(
    headMe,
    overviewDto({
      unit: 'Ocean',
      noLogwork: [
        { personnelId: 'TNM001', fullName: 'Nguyễn Văn A' },
        { personnelId: 'TNM010', fullName: 'Phạm Head Ocean' },
      ],
    }),
  );
  const block = await screen.findByRole('region', { name: 'No logwork yet' });
  expect(within(block).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Nguyễn Văn A', 'Phạm Head Ocean']);
});

test('ai cũng đã có logwork: một dòng chữ', async () => {
  show(headMe, overviewDto({ unit: 'Ocean', noLogwork: [] }));
  const block = await screen.findByRole('region', { name: 'No logwork yet' });
  expect(within(block).getByText('Everyone has logged work today')).toBeInTheDocument();
  expect(within(block).queryByRole('list')).not.toBeInTheDocument();
});

test('không có trường noLogwork (trước 15:00, hoặc không phải Head): không có khối', async () => {
  show(adminMe, overviewDto());
  await screen.findByRole('region', { name: 'Right now' });
  expect(screen.queryByRole('region', { name: 'No logwork yet' })).not.toBeInTheDocument();
});
