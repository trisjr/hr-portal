import { expect, test } from 'vitest';
import { parseLocalDate as d } from '../../shared/time.js';
import { makeDataset, makeRequest, PEOPLE, unitOf, world } from '../testing/fixtures.js';
import { createdOnDate, pendingApprovals, pendingFor, waitsForAdmin } from './pending.js';

const id = (p: keyof typeof PEOPLE) => PEOPLE[p].personnelId;

function dataset(requests = [
  makeRequest({ personnelId: id('an'), type: 'NO_LOGWORK', shift: null, approver: id('chi') }),
  makeRequest({ personnelId: id('dung'), type: 'MISSING_PUNCH', shift: 'Chiều', approver: id('em') }),
  makeRequest({ personnelId: id('em'), type: 'LATE_GRACE', shift: 'Chiều', approver: id('giang') }),
  makeRequest({ personnelId: id('giang'), type: 'NO_LOGWORK', shift: null, approver: id('hoa') }),
]) {
  return makeDataset({ employees: world().employees, requests });
}

test('pendingApprovals: chỉ Chờ duyệt', () => {
  const ds = dataset([
    makeRequest({ personnelId: id('an'), type: 'NO_LOGWORK', shift: null, approver: id('chi') }),
    makeRequest({ personnelId: id('an'), type: 'MISSING_PUNCH', approver: id('chi'), status: 'Đã duyệt' }),
    makeRequest({ personnelId: id('an'), type: 'LATE_GRACE', approver: id('chi'), status: 'Từ chối' }),
  ]);
  const items = pendingApprovals(ds);
  expect(items.map((i) => i.request.type)).toEqual(['NO_LOGWORK']);
  expect(items[0]).toMatchObject({
    requesterName: PEOPLE.an.fullName,
    requesterUnit: unitOf('Mountain'),
    approverRole: 'Head',
    approverUnit: unitOf('Mountain'),
  });
});

test('pendingApprovals: đơn có workDate ngày trước vẫn có mặt, cũ trước', () => {
  const ds = dataset([
    makeRequest({
      personnelId: id('an'),
      type: 'NO_LOGWORK',
      shift: null,
      approver: id('chi'),
      workDate: d('2026-12-08'),
      createdAt: new Date('2026-12-09T03:00:00Z'),
    }),
    makeRequest({
      personnelId: id('binh'),
      type: 'MISSING_PUNCH',
      approver: id('chi'),
      workDate: d('2026-11-20'),
      createdAt: new Date('2026-11-21T03:00:00Z'),
    }),
  ]);
  expect(pendingApprovals(ds).map((i) => i.request.workDate)).toEqual([d('2026-11-20'), d('2026-12-08')]);
});

test('pendingFor Head: chỉ đơn có approver là Head của Unit, không có LATE_GRACE', () => {
  const items = pendingApprovals(dataset());
  const ocean = pendingFor({ role: 'Head', unit: unitOf('Ocean') }, items);
  // Cùng Unit Ocean còn đơn LATE_GRACE của Head Ocean, nhưng approver là Admin nên không có.
  expect(ocean.map((i) => i.request.type)).toEqual(['MISSING_PUNCH']);
  const mountain = pendingFor({ role: 'Head', unit: unitOf('Mountain') }, items);
  expect(mountain.map((i) => i.request.type)).toEqual(['NO_LOGWORK']);
  expect(pendingFor({ role: 'Head', unit: unitOf('Pixel') }, items)).toEqual([]);
});

test('pendingFor Admin: gồm đơn chờ Admin, chờ CEO và chờ Head', () => {
  const items = pendingApprovals(dataset());
  const admin = pendingFor({ role: 'Admin' }, items);
  expect(admin.map((i) => i.request.type).sort()).toEqual(['LATE_GRACE', 'MISSING_PUNCH', 'NO_LOGWORK', 'NO_LOGWORK']);
  expect(pendingFor({ role: 'CEO' }, items)).toHaveLength(4);
});

test('đơn không có người duyệt (approver trống hoặc không tìm thấy) là đơn chờ Admin', () => {
  const ds = dataset([
    makeRequest({ personnelId: id('an'), type: 'NO_LOGWORK', shift: null, approver: null }),
    makeRequest({ personnelId: id('binh'), type: 'MISSING_PUNCH', approver: 'TNM999' }),
    makeRequest({ personnelId: id('dung'), type: 'MISSING_PUNCH', shift: 'Chiều', approver: id('em') }),
    makeRequest({ personnelId: id('giang'), type: 'NO_LOGWORK', shift: null, approver: id('hoa') }),
  ]);
  const items = pendingApprovals(ds);
  expect(items.map((i) => [i.requesterName, i.approverRole])).toEqual([
    [PEOPLE.an.fullName, null],
    [PEOPLE.binh.fullName, null],
    [PEOPLE.dung.fullName, 'Head'],
    [PEOPLE.giang.fullName, 'CEO'],
  ]);
  expect(items.map(waitsForAdmin)).toEqual([true, true, false, true]);
  // Admin thấy 2 đơn mồ côi, đơn chờ Head và đơn chờ CEO (ADR 0012).
  expect(pendingFor({ role: 'Admin' }, items).map((i) => i.requesterName)).toEqual([
    PEOPLE.an.fullName,
    PEOPLE.binh.fullName,
    PEOPLE.dung.fullName,
    PEOPLE.giang.fullName,
  ]);
  // Head không thấy đơn mồ côi; CEO thấy mọi đơn.
  expect(pendingFor({ role: 'Head', unit: unitOf('Mountain') }, items)).toEqual([]);
  expect(pendingFor({ role: 'CEO' }, items)).toHaveLength(4);
});

test('waitsForAdmin: đơn có người duyệt là CEO tính như đơn chờ Admin', () => {
  const items = pendingApprovals(dataset([makeRequest({ personnelId: id('giang'), type: 'NO_LOGWORK', shift: null, approver: id('hoa') })]));
  expect(items.map((i) => i.approverRole)).toEqual(['CEO']);
  expect(items.map(waitsForAdmin)).toEqual([true]);
  expect(pendingFor({ role: 'Admin' }, items)).toHaveLength(1);
});

test('createdOnDate: 2026-12-07T17:00:00Z là 2026-12-08', () => {
  const r = makeRequest({ personnelId: id('an'), createdAt: new Date('2026-12-07T17:00:00Z') });
  expect(createdOnDate(r)).toBe(d('2026-12-08'));
  const before = makeRequest({ personnelId: id('an'), createdAt: new Date('2026-12-07T16:59:00Z') });
  expect(createdOnDate(before)).toBe(d('2026-12-07'));
});
