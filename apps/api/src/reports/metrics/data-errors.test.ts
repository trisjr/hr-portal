import { describe, expect, test } from 'vitest';
import type { NotificationEntry } from '../../shared/model/notification.js';
import { instantAt, parseLocalDate as d, parseLocalTime } from '../../shared/time.js';
import { LABELS } from '../labels.js';
import { makeDataset, makeRecord, PEOPLE, punch, world } from '../testing/fixtures.js';
import { makeEmployee, unitOf } from '../../shared/testing/fixtures.js';
import { scriptedRules } from '../testing/scripted-rules.js';
import { dataErrors, notificationFailures } from './data-errors.js';

const L = LABELS.dataErrors;
const rules = scriptedRules();
const DAY = d('2026-12-08');
const an = PEOPLE.an;

test('dataErrors: dữ liệu sạch không có lỗi', () => {
  expect(dataErrors(world(), DAY, rules)).toEqual([]);
});

test('dataErrors: Out sáng sớm hơn In sáng', () => {
  const ds = world();
  ds.records = [
    makeRecord(an.personnelId, '2026-12-08', {
      inMorning: punch('2026-12-08', '08:00'),
      outMorning: punch('2026-12-08', '07:00'),
    }),
  ];
  expect(dataErrors(ds, DAY, rules)).toEqual([
    { kind: 'PUNCH_ORDER', text: L.outBeforeIn(an.fullName, L.parts.morning) },
  ]);
});

test('dataErrors: Out chiều không có In chiều', () => {
  const ds = world();
  ds.records = [makeRecord(an.personnelId, '2026-12-08', { outAfternoon: punch('2026-12-08', '17:30') })];
  expect(dataErrors(ds, DAY, rules)).toEqual([
    { kind: 'PUNCH_ORDER', text: L.outWithoutIn(an.fullName, L.parts.afternoon) },
  ]);
});

test('dataErrors: bản ghi cuối tuần so inMorning với outAfternoon và không báo sai', () => {
  const ds = world();
  ds.records = [
    makeRecord(an.personnelId, '2026-12-12', {
      inMorning: punch('2026-12-12', '09:00'),
      outAfternoon: punch('2026-12-12', '15:00'),
    }),
  ];
  expect(dataErrors(ds, d('2026-12-12'), rules)).toEqual([]);

  ds.records = [
    makeRecord(an.personnelId, '2026-12-12', {
      inMorning: punch('2026-12-12', '15:00'),
      outAfternoon: punch('2026-12-12', '09:00'),
    }),
  ];
  expect(dataErrors(ds, d('2026-12-12'), rules).map((e) => e.kind)).toEqual(['PUNCH_ORDER']);
});

test('dataErrors: chỉ xét bản ghi của đúng ngày báo cáo', () => {
  const ds = world();
  ds.records = [makeRecord(an.personnelId, '2026-12-07', { outMorning: punch('2026-12-07', '12:00') })];
  expect(dataErrors(ds, DAY, rules)).toEqual([]);
});

test('dataErrors: Unit có 0 Head và Unit có 2 Head', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM810', unit: unitOf('Pixel'), role: 'Member' }));
  ds.employees.push(makeEmployee({ personnelId: 'TNM811', unit: unitOf('Ocean'), role: 'Head' }));
  const errors = dataErrors(ds, DAY, rules).filter((e) => e.kind === 'UNIT_HEAD_COUNT');
  expect(errors.map((e) => e.text)).toEqual([L.unitHeadCount('Ocean', 2), L.unitHeadCount('Pixel', 0)]);
});

test('dataErrors: Unit chỉ có Admin và CEO không cần Head', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM818', unit: unitOf('BOD'), role: 'CEO' }));
  ds.employees.push(makeEmployee({ personnelId: 'TNM819', unit: unitOf('BOD'), role: 'Admin' }));
  expect(dataErrors(ds, DAY, rules)).toEqual([]);
});

test('dataErrors: Unit chỉ có 1 Head, không có Member, không phải lỗi', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM820', unit: unitOf('Moon Nomad'), role: 'Head' }));
  expect(dataErrors(ds, DAY, rules)).toEqual([]);
});

test('dataErrors: Unit không còn người Active không bị báo số Head', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM814', unit: unitOf('Pixel'), active: false, endDate: d('2026-11-30') }));
  expect(dataErrors(ds, DAY, rules)).toEqual([]);
});

test('dataErrors: Member, Admin, CEO không có Unit không phải lỗi', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM812', unit: null, role: 'Member' }));
  ds.employees.push(makeEmployee({ personnelId: 'TNM815', unit: null, role: 'Admin' }));
  ds.employees.push(makeEmployee({ personnelId: 'TNM816', unit: null, role: 'CEO' }));
  expect(dataErrors(ds, DAY, rules)).toEqual([]);
});

test('dataErrors: Head không có Unit', () => {
  const ds = world();
  ds.employees.push(makeEmployee({ personnelId: 'TNM817', fullName: 'Head lạc', unit: null, role: 'Head' }));
  expect(dataErrors(ds, DAY, rules)).toEqual([
    { kind: 'UNIT_MISSING', text: 'Head lạc: Head is missing a Unit' },
  ]);
});

test('dataErrors: Active = Không mà EndDate = null', () => {
  const ds = world();
  ds.employees.push(
    makeEmployee({ personnelId: 'TNM813', fullName: 'Nghỉ chưa ngày', unit: unitOf('Mountain'), active: false, endDate: null }),
  );
  expect(dataErrors(ds, DAY, rules)).toEqual([
    { kind: 'INACTIVE_NO_END_DATE', text: L.inactiveNoEndDate('Nghỉ chưa ngày') },
  ]);
});

test('dataErrors: hai dòng nghỉ trùng ca', () => {
  const ds = world();
  ds.leaves = [
    { id: 'a', personnelId: an.personnelId, date: DAY, type: 'P', half: 'FULL_DAY' },
    { id: 'b', personnelId: an.personnelId, date: DAY, type: 'KL', half: 'MORNING' },
    { id: 'c', personnelId: PEOPLE.binh.personnelId, date: DAY, type: 'P', half: 'MORNING' },
    { id: 'd', personnelId: PEOPLE.binh.personnelId, date: DAY, type: 'P', half: 'AFTERNOON' },
  ];
  expect(dataErrors(ds, DAY, rules)).toEqual([
    { kind: 'LEAVE_OVERLAP', text: L.leaveOverlap(an.fullName, 'MORNING') },
  ]);
});

describe('notificationFailures (ngày D, now = D 18:00)', () => {
  const now = instantAt(DAY, parseLocalTime('18:00'));
  const entry = (patch: Partial<NotificationEntry>): NotificationEntry => ({
    key: 'k',
    recipient: 'an@example.test',
    target: 'user',
    kind: 'CHECK_IN',
    workDate: DAY,
    card: {},
    status: 'QUEUED',
    error: null,
    createdAt: now,
    updatedAt: now,
    ...patch,
  });
  const failures = (...notifications: NotificationEntry[]) => notificationFailures(makeDataset({ notifications }), DAY, now);
  const createdAt = (time: string) => instantAt(DAY, parseLocalTime(time));

  test('Lỗi của ngày D có trong danh sách, kèm lỗi', () => {
    expect(failures(entry({ status: 'FAILED', error: 'Teams 502' }))).toEqual([
      { recipient: 'an@example.test', kind: 'CHECK_IN', error: 'Teams 502' },
    ]);
  });

  test('Chờ gửi tạo lúc 17:45 (đúng 15 phút) có, error là null', () => {
    expect(failures(entry({ createdAt: createdAt('17:45') }))).toEqual([
      { recipient: 'an@example.test', kind: 'CHECK_IN', error: null },
    ]);
  });

  test('Chờ gửi tạo lúc 17:46 chưa tới 15 phút thì không có', () => {
    expect(failures(entry({ createdAt: createdAt('17:46') }))).toEqual([]);
  });

  test('Đã gửi không có, dù tạo từ lâu', () => {
    expect(failures(entry({ status: 'SENT', createdAt: createdAt('08:00') }))).toEqual([]);
  });

  test('Lỗi của ngày khác không có', () => {
    expect(failures(entry({ status: 'FAILED', error: 'x', workDate: d('2026-12-07') }))).toEqual([]);
  });
});
