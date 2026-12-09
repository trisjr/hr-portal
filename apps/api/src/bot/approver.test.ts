import { describe, expect, test } from 'vitest';
import type { Employee } from '../shared/model/employee.js';
import type { HrRequest } from '../shared/model/request.js';
import { canDecide, resolveApprover } from './approver.js';
import { fixtureEmployees } from './testing/fixtures.js';

const all = fixtureEmployees();
const byId = (id: string, list: Employee[] = all) => list.find((e) => e.personnelId === id)!;
const approverOf = (requester: string, list: Employee[] = all) => resolveApprover(byId(requester, list), list)?.personnelId ?? null;
const req = (personnelId: string) => ({ requestId: 'R', personnelId }) as HrRequest;

describe('resolveApprover: thẻ duyệt về Admin, CEO chỉ khi không còn Admin nào khác', () => {
  test('đơn của Member, Head và CEO về Admin có PersonnelID nhỏ nhất', () => {
    for (const id of ['TNM001', 'TNM002', 'TNM010', 'TNM030']) expect(approverOf(id)).toBe('TNM020');
  });

  test('đơn của Admin về Admin kia, không bao giờ về chính người nộp hay CEO', () => {
    expect(approverOf('TNM020')).toBe('TNM021');
    expect(approverOf('TNM021')).toBe('TNM020');
  });

  test('Admin không active bị bỏ qua; không còn Admin nào khác thì null', () => {
    const noFirstAdmin = all.map((e) => (e.personnelId === 'TNM020' ? { ...e, active: false } : e));
    expect(approverOf('TNM001', noFirstAdmin)).toBe('TNM021');
    expect(approverOf('TNM021', noFirstAdmin)).toBe('TNM030');
    expect(approverOf('TNM001', all.filter((e) => e.role !== 'Admin' && e.role !== 'CEO'))).toBeNull();
  });

  test('CEO Active chỉ nhận đơn khi không còn Admin nào khác người nộp', () => {
    const onlyCeo = all.filter((e) => e.role !== 'Admin');
    expect(approverOf('TNM001', onlyCeo)).toBe('TNM030');
    expect(approverOf('TNM001', all)).toBe('TNM020');
    const adminOnlyRequester = all.filter((e) => e.personnelId !== 'TNM021');
    expect(approverOf('TNM020', adminOnlyRequester)).toBe('TNM030');
  });

  test('CEO có PersonnelID nhỏ hơn Admin thì đơn vẫn về Admin', () => {
    const lowCeo = all.map((e) => (e.role === 'CEO' ? { ...e, personnelId: 'TNM000' } : e));
    expect(approverOf('TNM001', lowCeo)).toBe('TNM020');
  });

  test('đơn của CEO không về chính CEO; không có Admin nào thì null', () => {
    expect(approverOf('TNM030', all.filter((e) => e.role !== 'Admin'))).toBeNull();
  });

  test('CEO không Active bị bỏ qua khi làm người duyệt dự phòng', () => {
    const noAdminCeoOff = all.filter((e) => e.role !== 'Admin').map((e) => (e.role === 'CEO' ? { ...e, active: false } : e));
    expect(approverOf('TNM001', noAdminCeoOff)).toBeNull();
  });
});

describe('canDecide: Admin và CEO, trừ đơn của chính mình', () => {
  test('cả hai Admin quyết được đơn của Member và Head', () => {
    for (const admin of ['TNM020', 'TNM021']) {
      expect(canDecide(byId(admin), req('TNM001'))).toBe(true);
      expect(canDecide(byId(admin), req('TNM010'))).toBe(true);
    }
  });

  test('Admin không quyết được đơn của chính mình, Admin kia thì được', () => {
    expect(canDecide(byId('TNM020'), req('TNM020'))).toBe(false);
    expect(canDecide(byId('TNM021'), req('TNM020'))).toBe(true);
  });

  test('Head và Member không quyết đơn nào', () => {
    for (const id of ['TNM010', 'TNM002']) expect(canDecide(byId(id), req('TNM001'))).toBe(false);
  });

  test('CEO quyết được đơn của người khác, không quyết được đơn của chính mình', () => {
    expect(canDecide(byId('TNM030'), req('TNM001'))).toBe(true);
    expect(canDecide(byId('TNM030'), req('TNM020'))).toBe(true);
    expect(canDecide(byId('TNM030'), req('TNM030'))).toBe(false);
  });

  test('CEO không Active không được', () => {
    expect(canDecide({ ...byId('TNM030'), active: false }, req('TNM001'))).toBe(false);
  });

  test('Admin không active không được', () => {
    expect(canDecide({ ...byId('TNM021'), active: false }, req('TNM001'))).toBe(false);
  });
});
