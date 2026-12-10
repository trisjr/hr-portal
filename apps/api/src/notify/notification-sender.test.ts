import { describe, expect, test } from 'vitest';
import { makeTestDeps, vn, D } from '../bot/testing/fixtures.js';
import { cardKey, type CardIntent } from '../shared/ports/card-sender.js';
import { linkFor } from './notification-card.js';
import { NotificationSender } from './notification-sender.js';

const BASE = 'https://hr.example.com';
const INTENT: CardIntent = { kind: 'CHECK_IN', workDate: D, shift: 'MORNING' };
const CHAT = '19:admins@thread.v2';
const APPROVAL: CardIntent = { kind: 'APPROVAL', workDate: D, requestId: 'REQ-1', outcome: null };

function setup() {
  const t = makeTestDeps(vn('2026-12-07', '08:00'));
  let kicks = 0;
  const sender = new NotificationSender({
    employees: t.repos.employees,
    notifications: t.repos.notifications,
    baseUrl: BASE,
    adminChatId: CHAT,
    kick: () => kicks++,
  });
  const items = () => t.repos.notifications.listInRange(D, D);
  return { t, sender, items, kicks: () => kicks };
}

describe('NotificationSender', () => {
  test('gửi tới person: recipient là email nhân viên, item mang key, loại, ngày và thẻ có link', async () => {
    const { t, sender, items } = setup();
    const target = { kind: 'person', personnelId: 'TNM001' } as const;
    await sender.send(target, INTENT);

    const [item, ...rest] = await items();
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      key: cardKey(target, INTENT),
      recipient: t.employee('TNM001').email,
      kind: 'CHECK_IN',
      target: 'user',
      workDate: D,
      status: 'Chờ gửi',
    });
    expect(JSON.stringify(item!.card)).toContain(linkFor(INTENT, BASE));
  });

  test('gửi tới email: dùng đúng email đó, không cần có trong HR_Employees', async () => {
    const { sender, items } = setup();
    await sender.send({ kind: 'email', email: 'Owner@Tenomad.com' }, { kind: 'ADMIN_ALERT', workDate: D, alertId: 'A1', message: 'x' });
    expect((await items()).map((i) => i.recipient)).toEqual(['Owner@Tenomad.com']);
  });

  test('personnelId lạ: reject, có personnelId trong lỗi, không có item nào', async () => {
    const { sender, items } = setup();
    await expect(sender.send({ kind: 'person', personnelId: 'TNM999' }, INTENT)).rejects.toThrow('TNM999');
    expect(await items()).toEqual([]);
  });

  test('nhân viên có email rỗng: reject, không có item nào', async () => {
    const { t, sender, items } = setup();
    t.repos.employees.seed([{ ...t.employee('TNM001'), personnelId: 'TNM090', email: '  ' }]);
    await expect(sender.send({ kind: 'person', personnelId: 'TNM090' }, INTENT)).rejects.toThrow('TNM090');
    expect(await items()).toEqual([]);
  });

  test('kick được gọi đúng một lần sau mỗi send thành công', async () => {
    const { sender, kicks } = setup();
    await sender.send({ kind: 'person', personnelId: 'TNM001' }, INTENT);
    expect(kicks()).toBe(1);
    await sender.send({ kind: 'email', email: 'a@x.com' }, INTENT);
    expect(kicks()).toBe(2);
  });

  test('enqueue ném lỗi thì không kick', async () => {
    const { t, sender, kicks } = setup();
    t.repos.notifications.enqueue = () => Promise.reject(new Error('hỏng'));
    await expect(sender.send({ kind: 'person', personnelId: 'TNM001' }, INTENT)).rejects.toThrow('hỏng');
    await expect(sender.send({ kind: 'person', personnelId: 'TNM999' }, INTENT)).rejects.toThrow();
    expect(kicks()).toBe(0);
  });

  test('gửi tới Nhóm Admin: recipient là ID group chat đã cấu hình, target group', async () => {
    const { sender, items } = setup();
    await sender.send({ kind: 'adminChat' }, APPROVAL);
    expect(await items()).toEqual([expect.objectContaining({ recipient: CHAT, target: 'group', kind: 'APPROVAL' })]);
  });

  test('chưa cấu hình ID group chat: gửi tới Nhóm Admin bị reject, không có item', async () => {
    const t = makeTestDeps(vn('2026-12-07', '08:00'));
    const sender = new NotificationSender({ employees: t.repos.employees, notifications: t.repos.notifications, baseUrl: BASE, adminChatId: null });
    await expect(sender.send({ kind: 'adminChat' }, APPROVAL)).rejects.toThrow('NOTIFY_ADMIN_CHAT_ID');
    expect(await t.repos.notifications.listInRange(D, D)).toEqual([]);
  });

  test('update: thay thẻ của item cùng cardKey bằng thẻ mới, đưa về Chờ gửi và kick', async () => {
    const { sender, items, kicks } = setup();
    const target = { kind: 'adminChat' } as const;
    await sender.send(target, APPROVAL);
    const decided: CardIntent = { ...APPROVAL, outcome: { status: 'Accepted', by: 'Ngọc', at: vn('2026-12-07', '09:12') } };
    await sender.update(target, decided);
    const [item, ...rest] = await items();
    expect(rest).toEqual([]);
    expect(item).toMatchObject({ key: cardKey(target, APPROVAL), status: 'Chờ gửi' });
    expect(JSON.stringify(item!.card)).toContain('Accepted by Ngọc at 09:12');
    expect(kicks()).toBe(2);
  });

  test('update khi chưa từng gửi thẻ đó: không tạo item', async () => {
    const { sender, items } = setup();
    await sender.update({ kind: 'adminChat' }, APPROVAL);
    expect(await items()).toEqual([]);
  });

  test('gửi hai lần cùng intent thì chỉ có 1 item', async () => {
    const { sender, items } = setup();
    const target = { kind: 'person', personnelId: 'TNM001' } as const;
    await sender.send(target, INTENT);
    await sender.send(target, INTENT);
    expect(await items()).toHaveLength(1);
  });
});
