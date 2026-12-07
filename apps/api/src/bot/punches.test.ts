import { describe, expect, test } from 'vitest';
import type { AttendanceRecord } from '../shared/model/attendance.js';
import type { Employee } from '../shared/model/employee.js';
import { parseLocalDate } from '../shared/time.js';
import { applyPunch, emptyRecord, type ApplyPunchInput } from './punches.js';
import { vn } from './testing/fixtures.js';

const D = parseLocalDate('2026-12-07');
const EMP: Employee = {
  id: 'EMP-1',
  personnelId: 'TNM001',
  fullName: 'Nguyễn Văn A',
  email: 'a@tenomad.com',
  unit: { id: 'UNIT-Ocean', name: 'Ocean' },
  role: 'Member',
  attendanceRequired: true,
  logworkRequired: true,
  active: true,
  startDate: parseLocalDate('2026-01-01'),
  endDate: null,
  unitHistory: null,
  shortName: null,
  clickUpSyncEnabled: false,
};
const at = (t: string) => vn('2026-12-07', t);

function deepFreeze<T>(o: T): T {
  if (typeof o === 'object' && o !== null && !(o instanceof Date)) {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}

function existing(patch: Partial<AttendanceRecord>): AttendanceRecord {
  return deepFreeze({ ...emptyRecord(EMP, D), ...patch });
}

function punch(patch: Partial<ApplyPunchInput>) {
  return applyPunch({
    current: null,
    employee: EMP,
    workDate: D,
    slot: 'inMorning',
    at: at('08:05'),
    trigger: 'self',
    device: { ip: '198.51.100.4', userAgent: null },
    overwrite: false,
    ...patch,
  });
}

describe('applyPunch', () => {
  test('lượt đầu tạo bản ghi đúng recordId, fullName, unit', () => {
    const { record } = punch({});
    expect(record).toMatchObject({
      recordId: 'ATT-20261207-TNM001',
      fullName: 'Nguyễn Văn A',
      unit: { id: 'UNIT-Ocean', name: 'Ocean' },
      inMorning: at('08:05'),
    });
  });

  test('self: SourceAudit có Tự bấm Teams, change source null', () => {
    const { record, changes } = punch({});
    expect(record.sourceAudit).toEqual(['Tự bấm Teams']);
    expect(changes).toEqual([{ slot: 'inMorning', oldValue: null, newValue: at('08:05'), source: null }]);
  });

  test('self không ghi đè mốc đã có: changes rỗng', () => {
    const current = existing({ inMorning: at('08:05'), sourceAudit: ['Tự bấm Teams'] });
    const { record, changes } = punch({ current, at: at('08:20') });
    expect(changes).toEqual([]);
    expect(record.inMorning).toEqual(at('08:05'));
  });

  test('proxy overwrite: ghi đè, change có oldValue cũ, source ADMIN_PROXY', () => {
    const current = existing({ inMorning: at('08:40') });
    const { record, changes } = punch({ current, at: at('08:00'), trigger: 'proxy', overwrite: true });
    expect(record.inMorning).toEqual(at('08:00'));
    expect(record.sourceAudit).toContain('ADMIN_PROXY');
    expect(changes).toEqual([{ slot: 'inMorning', oldValue: at('08:40'), newValue: at('08:00'), source: 'ADMIN_PROXY' }]);
  });

  test('proxy không overwrite: mốc đã có giữ nguyên', () => {
    const current = existing({ inMorning: at('08:40') });
    const { record, changes } = punch({ current, at: at('08:00'), trigger: 'proxy', overwrite: false });
    expect(record.inMorning).toEqual(at('08:40'));
    expect(record.sourceAudit).toEqual([]);
    expect(changes).toEqual([]);
  });

  test('ghi đè bằng đúng giá trị cũ: không có change', () => {
    const current = existing({ inMorning: at('08:00') });
    const { changes } = punch({ current, at: at('08:00'), trigger: 'proxy', overwrite: true });
    expect(changes).toEqual([]);
  });

  test('self In chiều khi có In sáng, thiếu Out sáng: không tự điền Out sáng (ADR 0001)', () => {
    const current = existing({ inMorning: at('08:05'), sourceAudit: ['Tự bấm Teams'] });
    const { record, changes } = punch({ current, slot: 'inAfternoon', at: at('13:35') });
    expect(record.outMorning).toBeNull();
    expect(record.flags).toEqual([]);
    expect(changes).toEqual([{ slot: 'inAfternoon', oldValue: null, newValue: at('13:35'), source: null }]);
  });

  test('SourceAudit không trùng khi bấm 2 nguồn giống nhau', () => {
    const current = existing({ inMorning: at('08:05'), sourceAudit: ['Tự bấm Teams'] });
    const { record } = punch({ current, slot: 'outMorning', at: at('12:01') });
    expect(record.sourceAudit).toEqual(['Tự bấm Teams']);
  });
});
