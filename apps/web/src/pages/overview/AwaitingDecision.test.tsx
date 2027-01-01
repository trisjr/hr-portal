// Khối "Awaiting decision" của Overview (#205): chỉ những gì người xem thấy và bấm được.
import type { MeDto, OverviewAwaitingDecisionDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, meDto, ownerMe } from '@/testing/me';
import { overviewDto } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

const QUEUE: OverviewAwaitingDecisionDto = {
  lateGrace: { count: 1, oldestWorkDate: '2026-12-08' },
  absentShifts: { count: 3, oldestWorkDate: '2026-12-09' },
  missingLogwork: { count: 2, oldestWorkDate: '2026-12-07' },
};

async function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
  await screen.findByRole('region', { name: 'Right now' });
  return screen.queryByRole('region', { name: 'Awaiting decision' });
}

/** Mỗi loại việc: nhãn, số, rồi ngày công cũ nhất. */
const rows = (block: HTMLElement) => within(block).queryAllByRole('term').map((dt) => dt.parentElement!.textContent);

test('có adminRights: thấy số theo loại kèm ngày công cũ nhất, và nút mở Approvals', async () => {
  const block = (await show(adminMe, overviewDto({ awaitingDecision: QUEUE })))!;
  expect(rows(block)).toEqual([
    'Late grace requests1since 08/12/2026',
    'Absent shifts3since 09/12/2026',
    'Missing logwork days2since 07/12/2026',
  ]);
  expect(within(block).getByRole('link', { name: 'Open Approvals' })).toHaveAttribute('href', '/duyet');
});

test.each([
  ['owner không có hồ sơ', ownerMe],
  ['người xem có hồ sơ', meDto('Admin', { can: { ...adminMe.can, adminRights: false } })],
] satisfies [string, MeDto][])('không có adminRights (%s): thấy số, không có nút', async (_, me) => {
  const block = (await show(me, overviewDto({ awaitingDecision: QUEUE })))!;
  expect(rows(block)).toHaveLength(3);
  expect(within(block).queryByRole('link', { name: 'Open Approvals' })).not.toBeInTheDocument();
});

test('loại không có việc: số 0, không ghi ngày', async () => {
  const block = (await show(adminMe, overviewDto({ awaitingDecision: { ...QUEUE, lateGrace: { count: 0 } } })))!;
  expect(rows(block)[0]).toBe('Late grace requests0');
});

test('hàng chờ rỗng: một dòng chữ', async () => {
  const empty = { lateGrace: { count: 0 }, absentShifts: { count: 0 }, missingLogwork: { count: 0 } };
  const block = (await show(adminMe, overviewDto({ awaitingDecision: empty })))!;
  expect(within(block).getByText('Nothing awaiting a decision')).toBeInTheDocument();
  expect(rows(block)).toEqual([]);
});

test('dòng chốt công tháng khi server gửi', async () => {
  const monthClose = { month: '12/2026', closesAt: '2027-01-01T03:30:00.000Z', absentShifts: 2, missingLogwork: 1 };
  const block = (await show(adminMe, overviewDto({ awaitingDecision: { ...QUEUE, monthClose } })))!;
  expect(
    within(block).getByText('Month close 12/2026 at 10:30 01/01 · 2 absent shifts, 1 missing logwork day still undecided'),
  ).toBeInTheDocument();
});

test('không có dòng chốt công khi server không gửi', async () => {
  const block = (await show(adminMe, overviewDto({ awaitingDecision: QUEUE })))!;
  expect(within(block).queryByText(/Month close/)).not.toBeInTheDocument();
});

test('Head không có khối này', async () => {
  expect(await show(headMe, overviewDto({ unit: 'Ocean' }))).toBeNull();
});
