import { describe, expect, test } from 'vitest';
import { parseLocalDate } from '../time.js';
import { cardKey, type CardTarget } from './card-sender.js';

const workDate = parseLocalDate('2026-12-07');
const person = (personnelId: string): CardTarget => ({ kind: 'person', personnelId });

describe('cardKey', () => {
  test('định dạng khóa', () => {
    expect(cardKey(person('TNM001'), { kind: 'CHECK_IN', workDate, shift: 'MORNING' })).toBe(
      'CARD-2026-12-07-CHECK_IN-MORNING-TNM001',
    );
  });

  test('khác ca hoặc khác người thì khác khóa', () => {
    const am = cardKey(person('TNM001'), { kind: 'CHECK_IN', workDate, shift: 'MORNING' });
    const pm = cardKey(person('TNM001'), { kind: 'CHECK_IN', workDate, shift: 'AFTERNOON' });
    const other = cardKey(person('TNM002'), { kind: 'CHECK_IN', workDate, shift: 'MORNING' });
    expect(new Set([am, pm, other]).size).toBe(3);
  });

  test('báo cáo Head của 2 Unit khác khóa', () => {
    const target = person('TNM010');
    const ocean = cardKey(target, {
      kind: 'REPORT',
      workDate,
      period: 'DAILY',
      audience: { role: 'Head', unit: { id: 'UNIT-Ocean', name: 'Ocean' } },
    });
    const pixel = cardKey(target, {
      kind: 'REPORT',
      workDate,
      period: 'DAILY',
      audience: { role: 'Head', unit: { id: 'UNIT-Pixel', name: 'Pixel' } },
    });
    expect(ocean).not.toBe(pixel);
  });

  test('cùng intent cùng người thì cùng khóa', () => {
    const intent = { kind: 'APPROVAL', workDate, requestId: 'REQ-1', outcome: null } as const;
    expect(cardKey(person('TNM001'), intent)).toBe(cardKey(person('TNM001'), { ...intent }));
  });

  test('thẻ Nhóm Admin: kết quả xử lý không đổi khóa, nên bản cập nhật trỏ đúng thẻ đã gửi', () => {
    const open = { kind: 'APPROVAL', workDate, requestId: 'REQ-1', outcome: null } as const;
    const decided = { ...open, outcome: { status: 'Accepted', by: 'Ngọc', at: new Date('2026-12-07T02:12:00Z') } } as const;
    expect(cardKey({ kind: 'adminChat' }, open)).toBe('CARD-2026-12-07-APPROVAL-REQ-1-ADMIN_CHAT');
    expect(cardKey({ kind: 'adminChat' }, decided)).toBe(cardKey({ kind: 'adminChat' }, open));
  });

  test('người nhận là email thì viết thường, không phân biệt hoa thường', () => {
    const alert = { kind: 'ADMIN_ALERT', workDate, alertId: 'A1', message: 'x' } as const;
    expect(cardKey({ kind: 'email', email: 'Owner@Tenomad.com' }, alert)).toMatch(/-owner@tenomad\.com$/);
    expect(cardKey({ kind: 'email', email: 'Owner@Tenomad.com' }, alert)).toBe(
      cardKey({ kind: 'email', email: 'owner@tenomad.com' }, alert),
    );
  });
});
