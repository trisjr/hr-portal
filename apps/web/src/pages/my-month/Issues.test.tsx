// Khối Điểm cần xử lý của trang My month (#380): từng loại điểm với việc làm được, giờ chốt, và lúc không có gì để sửa.
import type { AttendanceIssueGroupDto, MyMonthDto } from '@hr-portal/contract';
import { act, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json, liveEvents, mockApi, renderRoute } from '@/test-utils';
import { memberMe } from '@/testing/me';
import { myMonthDto } from './testing';

afterEach(() => vi.unstubAllGlobals());

const main = () => within(screen.getByRole('main'));

/** Mở trang tháng 12/2026; mỗi lượt tải trả một phần tử của `pages`. */
async function renderPage(...pages: Partial<MyMonthDto>[]) {
  let calls = 0;
  mockApi({ 'GET /api/me': () => json(memberMe), 'GET /api/my-month/2026-12': () => json(myMonthDto(pages[calls++])) });
  renderRoute('/cong-cua-toi?month=2026-12');
  await vi.waitFor(() => expect(main().queryByRole('status')).not.toBeInTheDocument());
}

const DEC: AttendanceIssueGroupDto = {
  month: '2026-12',
  closesAt: '2027-01-01T03:30:00.000Z',
  items: [
    { kind: 'absentShift', date: '2026-12-10', shift: 'AFTERNOON', checkInClosesAt: '2026-12-10T10:30:00.000Z' },
    { kind: 'missingEntry', date: '2026-12-09', shift: 'MORNING', slots: ['outMorning'] },
    { kind: 'missingLogwork', date: '2026-12-09' },
    { kind: 'absentShift', date: '2026-12-08', shift: 'MORNING', checkInClosesAt: null },
    { kind: 'missingEntry', date: '2026-12-07', shift: 'AFTERNOON', slots: ['inAfternoon', 'outAfternoon'] },
  ],
};

const rowsOf = (heading: string) => within(main().getByRole('region', { name: heading })).getAllByRole('listitem').map((li) => li.textContent);

test('mỗi điểm ghi ngày, ca, chuyện gì và việc làm được, cạnh giờ chốt tháng', async () => {
  await renderPage({ issues: [DEC] });
  expect(rowsOf('To fix before 10:30, 01/01')).toEqual([
    'Thu 10/12 · AfternoonAbsent shift. Tell Admin the reason. You can still check in until 17:30.',
    'Wed 09/12 · MorningOut is missing. Ask Admin to add it.',
    'Wed 09/12No logwork.Add logwork for Wed 09/12',
    'Tue 08/12 · MorningAbsent shift. Tell Admin the reason.',
    'Mon 07/12 · AfternoonIn and Out are missing. Ask Admin to add them.',
  ]);
  expect(main().getByText('5 items')).toBeInTheDocument();
});

test('ngày thiếu logwork dẫn tới đúng ngày đó trên trang Logwork', async () => {
  await renderPage({ issues: [DEC] });
  expect(main().getByRole('link', { name: 'Add logwork for Wed 09/12' })).toHaveAttribute('href', '/logwork?week=2026-W50#day-2026-12-09');
});

test('ngày 1 trước giờ chốt: điểm của tháng trước là nhóm riêng có tên tháng và giờ chốt riêng', async () => {
  const nov: AttendanceIssueGroupDto = { month: '2026-11', closesAt: '2026-12-01T03:30:00.000Z', items: [{ kind: 'missingEntry', date: '2026-11-30', shift: 'AFTERNOON', slots: ['outAfternoon'] }] };
  await renderPage({ issues: [nov, { ...DEC, items: DEC.items.slice(3, 4) }], days: [] });
  expect(rowsOf('November 2026 · To fix before 10:30, 01/12')).toEqual(['Mon 30/11 · AfternoonOut is missing. Ask Admin to add it.']);
  expect(rowsOf('To fix before 10:30, 01/01')).toEqual(['Tue 08/12 · MorningAbsent shift. Tell Admin the reason.']);
});

test('không có gì để sửa: một dòng nói vậy; điểm vừa xong thì trang đang mở tự bỏ', async () => {
  await renderPage({ issues: [{ ...DEC, items: DEC.items.slice(1, 2) }] }, { issues: [] });
  expect(main().getByText(/Out is missing/)).toBeInTheDocument();
  act(() => {
    liveEvents().open();
    liveEvents().emit('today');
  });
  expect(await main().findByText('Nothing to fix before 10:30, 01/01.')).toBeInTheDocument();
  expect(main().queryByText(/Out is missing/)).not.toBeInTheDocument();
});

test('tháng đã chốt không có khối này', async () => {
  await renderPage({ closed: true, issues: undefined });
  expect(main().getByText(/closed on/)).toBeInTheDocument();
  expect(main().queryByText(/to fix/i)).not.toBeInTheDocument();
});
