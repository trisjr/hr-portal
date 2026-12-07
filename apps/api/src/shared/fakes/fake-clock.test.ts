import { expect, test } from 'vitest';
import { FakeClock } from './fake-clock.js';

const at = (iso: string) => new Date(iso);

test('set rồi now trả đúng giờ đã đặt', () => {
  const clock = new FakeClock(at('2026-12-07T01:00:00Z'));
  clock.set(at('2026-12-07T05:00:00Z'));
  expect(clock.now().toISOString()).toBe('2026-12-07T05:00:00.000Z');
});

test('advance cộng đúng số ms', () => {
  const clock = new FakeClock(at('2026-12-07T01:00:00Z'));
  clock.advance(90_000);
  expect(clock.now().toISOString()).toBe('2026-12-07T01:01:30.000Z');
});

test('sửa giá trị now trả về không làm đổi clock', () => {
  const clock = new FakeClock(at('2026-12-07T01:00:00Z'));
  clock.now().setUTCHours(10);
  expect(clock.now().toISOString()).toBe('2026-12-07T01:00:00.000Z');
});

test('run: chạy tiếp từ giờ đang đặt cùng nhịp đồng hồ thật; set vẫn đặt lại giờ', () => {
  const real = new FakeClock(at('2030-01-01T00:00:00Z'));
  const clock = new FakeClock(at('2026-12-07T01:00:00Z'));
  real.advance(5_000);
  expect(clock.now().toISOString()).toBe('2026-12-07T01:00:00.000Z');
  clock.run(real);
  real.advance(5_000);
  expect(clock.now().toISOString()).toBe('2026-12-07T01:00:05.000Z');
  clock.set(at('2026-12-07T05:00:00Z'));
  real.advance(2_000);
  expect(clock.now().toISOString()).toBe('2026-12-07T05:00:02.000Z');
});
