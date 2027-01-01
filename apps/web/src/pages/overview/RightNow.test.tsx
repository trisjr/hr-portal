// Khối "Right now" của Overview (#204): chỉ những gì người xem thấy và bấm được.
import type { MeDto, OverviewDto } from '@hr-portal/contract';
import { screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, mockApi, renderRoute } from '@/test-utils';
import { adminMe, headMe, ownerMe } from '@/testing/me';
import { overviewDto, workingRightNow } from './testing';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function show(me: MeDto, data: OverviewDto) {
  mockApi({ 'GET /api/me': () => json(me), 'GET /api/overview': () => json(data) });
  renderRoute('/tong-quan');
  return screen.findByRole('region', { name: 'Right now' });
}

/** Giá trị đứng cùng nhãn `label`. */
const valueOf = (block: HTMLElement, label: string) => within(block).getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;

test('Admin thấy các số của hôm nay', async () => {
  const block = await show(adminMe, overviewDto());
  expect(valueOf(block, 'Checked in')).toBe('19 of 24 who must punch');
  expect(valueOf(block, 'Undecided absent shifts today')).toBe('2');
  expect(valueOf(block, 'Not checked out')).toBe('17');
  expect(valueOf(block, 'Late shifts')).toBe('21 graced shift');
  expect(valueOf(block, 'Leave and absence')).toBe('4P 2 · KL 1 · Ro 1');
  expect(valueOf(block, 'Missing punches')).toBe('3');
  expect(valueOf(block, 'Open shifts')).toBe('30');
});

test('số 0 đứng một mình, không kèm chi tiết toàn số 0', async () => {
  const block = await show(
    adminMe,
    overviewDto({ rightNow: workingRightNow({ late: { total: 0, graced: 0 }, absence: { P: 0, Ô: 0, KL: 0, Ro: 0 } }) }),
  );
  expect(valueOf(block, 'Late shifts')).toBe('0');
  expect(valueOf(block, 'Leave and absence')).toBe('0');
});

test('sau 08:30: danh sách ca vắng chờ quyết kèm ca, "See all" mở Attendance detail', async () => {
  const block = await show(adminMe, overviewDto());
  const list = within(block).getByRole('list', { name: 'Undecided absent shifts today' });
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Lê Văn C · Morning', 'Trần Thị B · Morning']);
  expect(within(block).getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/chi-tiet-cham-cong');
});

test('trước 08:30: ô và danh sách là Chưa check-in, ghi giờ thành ca vắng; quá 8 người thì ghi số còn lại', async () => {
  const people = Array.from({ length: 8 }, (_, i) => ({ personnelId: `P${i}`, fullName: `Người ${i + 1}` }));
  const block = await show(
    adminMe,
    overviewDto({ rightNow: workingRightNow({ notYetIn: { phase: 'notCheckedIn', until: '2026-12-09T01:30:00.000Z', total: 11, people } }) }),
  );
  expect(valueOf(block, 'Not checked in')).toBe('11Becomes an absent shift at 08:30');
  expect(within(within(block).getByRole('list', { name: 'Not checked in' })).getAllByRole('listitem')).toHaveLength(8);
  expect(within(block).getByText('+3 more')).toBeInTheDocument();
});

test('13:15 tới 14:00: ô riêng ca vắng sáng chờ quyết, kèm số và tên; quá 8 thì ghi số còn lại', async () => {
  const people = Array.from({ length: 8 }, (_, i) => ({ personnelId: `P${i}`, fullName: `Người ${i + 1}`, shift: 'MORNING' as const }));
  const block = await show(
    headMe,
    overviewDto({
      rightNow: workingRightNow({
        notYetIn: { phase: 'notCheckedIn', until: '2026-12-09T07:00:00.000Z', total: 5, people: [] },
        morningAbsences: { total: 10, people },
      }),
    }),
  );
  expect(valueOf(block, 'Not checked in')).toBe('5Becomes an absent shift at 14:00');
  expect(valueOf(block, 'Undecided absent shifts this morning')).toBe('10');
  const list = within(block).getByRole('list', { name: 'Undecided absent shifts this morning' });
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(people.map((p) => `${p.fullName} · Morning`));
  expect(within(block).getByText('+2 more')).toBeInTheDocument();
});

test('ngoài 13:15 tới 14:00: không có ô ca vắng sáng riêng', async () => {
  const block = await show(
    adminMe,
    overviewDto({ rightNow: workingRightNow({ notYetIn: { phase: 'notCheckedIn', until: '2026-12-09T01:30:00.000Z', total: 0, people: [] } }) }),
  );
  expect(within(block).queryByText(/undecided absent shifts/i)).not.toBeInTheDocument();
});

test('trước khi khung In mở: một dòng ghi giờ mở, chưa có danh sách', async () => {
  const block = await show(adminMe, overviewDto({ rightNow: workingRightNow({ notYetIn: { phase: 'beforeWindow', opensAt: '2026-12-09T00:45:00.000Z' } }) }));
  expect(within(block).getByText('Check-in opens at 07:45')).toBeInTheDocument();
  expect(within(block).queryByRole('list')).not.toBeInTheDocument();
});

test('danh sách rỗng là một dòng chữ', async () => {
  const block = await show(adminMe, overviewDto({ rightNow: workingRightNow({ notYetIn: { phase: 'absent', total: 0, people: [] } }) }));
  expect(within(block).getByText('No undecided absent shifts today')).toBeInTheDocument();
  expect(within(block).queryByRole('link', { name: 'See all' })).not.toBeInTheDocument();
});

test('ngày lễ và cuối tuần: một dòng nói vì sao không có điểm danh', async () => {
  const holiday = await show(adminMe, overviewDto({ rightNow: { kind: 'nonWorking', reason: 'holiday', holidayName: 'Quốc khánh' } }));
  expect(within(holiday).getByText('Holiday (Quốc khánh): no roll call today')).toBeInTheDocument();
  expect(within(holiday).queryByText('Checked in')).not.toBeInTheDocument();
});

test('cuối tuần', async () => {
  const weekend = await show(adminMe, overviewDto({ rightNow: { kind: 'nonWorking', reason: 'weekend', holidayName: null } }));
  expect(within(weekend).getByText('Weekend: no roll call today')).toBeInTheDocument();
});

test('Head thấy khối của Unit mình, không có nút nào', async () => {
  const block = await show(headMe, overviewDto({ unit: 'Ocean' }));
  expect(valueOf(block, 'Checked in')).toBe('19 of 24 who must punch');
  expect(within(block).queryAllByRole('button')).toEqual([]);
  expect(within(block).getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/chi-tiet-cham-cong');
});

test('owner không có hồ sơ thấy tên nhưng không có "See all" (Attendance detail cần hồ sơ)', async () => {
  const block = await show(ownerMe, overviewDto());
  expect(within(block).getByText('Lê Văn C')).toBeInTheDocument();
  expect(within(block).queryByRole('link', { name: 'See all' })).not.toBeInTheDocument();
});
