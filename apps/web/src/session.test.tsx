import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { SessionProvider, useMe } from './session';
import { callsTo, json, mockApi } from './test-utils';
import { memberMe } from './testing/me';

afterEach(() => vi.unstubAllGlobals());

function Who() {
  return <p>Xin chào {useMe().employee?.fullName}</p>;
}

test('đang nạp phiên hiện trạng thái đang tải', async () => {
  mockApi({ 'GET /api/me': () => new Promise<Response>(() => undefined) });
  render(
    <SessionProvider>
      <Who />
    </SessionProvider>,
  );
  expect(await screen.findByRole('status')).toHaveTextContent('Loading');
});

test('nạp xong thì dựng nội dung với người xem', async () => {
  mockApi({ 'GET /api/me': () => json(memberMe) });
  render(
    <SessionProvider>
      <Who />
    </SessionProvider>,
  );
  expect(await screen.findByText('Xin chào Nguyễn Văn A')).toBeInTheDocument();
});

test('lỗi nạp phiên hiện câu lỗi và Thử lại nạp lại được', async () => {
  let n = 0;
  const mock = mockApi({ 'GET /api/me': () => (++n === 1 ? json({ error: 'Bot gặp lỗi.' }, 500) : json(memberMe)) });
  render(
    <SessionProvider>
      <Who />
    </SessionProvider>,
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Unable to load session');
  expect(alert).toHaveTextContent('Bot gặp lỗi.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Xin chào Nguyễn Văn A')).toBeInTheDocument();
  expect(callsTo(mock, 'GET /api/me')).toHaveLength(2);
});
