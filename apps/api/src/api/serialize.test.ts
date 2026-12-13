import type { RequestStatus as RequestStatusDto, ViewDto } from '@hr-portal/contract';
import { expect, expectTypeOf, test } from 'vitest';
import type { ActionResult, View } from '../bot/view.js';
import type { Employee } from '../shared/model/employee.js';
import type { HrRequest, RequestStatus } from '../shared/model/request.js';
import { parseLocalDate } from '../shared/time.js';
import { toActionDto, toDto } from './serialize.js';

const DAY = parseLocalDate('2026-12-07');
const AT = new Date('2026-12-07T01:30:00.000Z');
const AT_ISO = '2026-12-07T01:30:00.000Z';
const LATER = new Date('2026-12-07T05:00:00.000Z');
const LATER_ISO = '2026-12-07T05:00:00.000Z';

const request: HrRequest = {
  requestId: 'REQ-20261207-TNM001-MISSING_PUNCH',
  type: 'MISSING_PUNCH',
  personnelId: 'TNM001',
  workDate: DAY,
  shift: null,
  reason: 'deadline',
  note: null,
  status: 'ACCEPTED',
  approver: 'TNM002',
  decidedBy: 'TNM002',
  decidedAt: AT,
  submitDeadline: LATER,
  createdAt: AT,
  version: 1,
  absence: null,
};

test('checkIn: Date → ISO, null giữ null, LocalDate giữ nguyên', () => {
  const open = toDto({ kind: 'checkIn', view: { personnelId: 'TNM001', workDate: DAY, shift: 'MORNING', state: { kind: 'open' } } });
  expect(open).toEqual({ kind: 'checkIn', view: { personnelId: 'TNM001', workDate: '2026-12-07', shift: 'MORNING', state: { kind: 'open' } } });

  const expired = toDto({
    kind: 'checkIn',
    view: { personnelId: 'TNM001', workDate: DAY, shift: 'MORNING', state: { kind: 'expired', inAt: null, outAt: null } },
  });
  expect(expired).toMatchObject({ view: { state: { kind: 'expired', inAt: null, outAt: null } } });

  const expiredIn = toDto({
    kind: 'checkIn',
    view: { personnelId: 'TNM001', workDate: DAY, shift: 'MORNING', state: { kind: 'expired', inAt: AT, outAt: LATER } },
  });
  expect(expiredIn).toMatchObject({ view: { state: { kind: 'expired', inAt: AT_ISO, outAt: LATER_ISO } } });

  const done = toDto({
    kind: 'checkIn',
    view: {
      personnelId: 'TNM001',
      workDate: DAY,
      shift: 'AFTERNOON',
      state: { kind: 'done', inAt: AT, late: { kind: 'askReason', lateMinutes: 12 }, outAt: null, note: 'kẹt xe', acceptsNote: false },
    },
  });
  expect(done).toEqual({
    kind: 'checkIn',
    view: {
      personnelId: 'TNM001',
      workDate: '2026-12-07',
      shift: 'AFTERNOON',
      state: { kind: 'done', inAt: AT_ISO, late: { kind: 'askReason', lateMinutes: 12 }, outAt: null, note: 'kẹt xe', acceptsNote: false },
    },
  });
});

test('checkOut: mọi state', () => {
  const base = { personnelId: 'TNM001', workDate: DAY, shift: 'MORNING' as const, logworkEditor: null };
  expect(toDto({ kind: 'checkOut', view: { ...base, state: { kind: 'open' } } })).toEqual({
    kind: 'checkOut',
    view: { ...base, workDate: '2026-12-07', state: { kind: 'open' } },
  });
  expect(toDto({ kind: 'checkOut', view: { ...base, state: { kind: 'expired', outAt: null } } })).toMatchObject({
    view: { state: { kind: 'expired', outAt: null } },
  });
  expect(toDto({ kind: 'checkOut', view: { ...base, state: { kind: 'expired', outAt: AT } } })).toMatchObject({
    view: { state: { kind: 'expired', outAt: AT_ISO } },
  });
  expect(toDto({ kind: 'checkOut', view: { ...base, state: { kind: 'early', endsAt: AT } } })).toMatchObject({
    view: { state: { kind: 'early', endsAt: AT_ISO } },
  });
  expect(toDto({ kind: 'checkOut', view: { ...base, state: { kind: 'done', outAt: AT, note: 'đi khám' } } })).toEqual({
    kind: 'checkOut',
    view: { ...base, workDate: '2026-12-07', state: { kind: 'done', outAt: AT_ISO, note: 'đi khám' } },
  });
});

test('approval: request, punches (có null và null cả khối) và mọi state', () => {
  const requester = { personnelId: 'TNM001', fullName: 'A', unit: null };
  const requestDto = {
    ...request,
    workDate: '2026-12-07',
    decidedAt: AT_ISO,
    createdAt: AT_ISO,
    submitDeadline: LATER_ISO,
  };
  const punches = { inMorning: AT, outMorning: null, inAfternoon: null, outAfternoon: LATER };

  expect(toDto({ kind: 'approval', view: { request, requester, punches, state: { kind: 'pending', approveBlocked: null, heldBy: { name: 'B', at: AT } } } })).toEqual({
    kind: 'approval',
    view: {
      request: requestDto,
      requester,
      punches: { inMorning: AT_ISO, outMorning: null, inAfternoon: null, outAfternoon: LATER_ISO },
      state: { kind: 'pending', approveBlocked: null, heldBy: { name: 'B', at: AT_ISO } },
    },
  });
  expect(toDto({ kind: 'approval', view: { request, requester, punches: null, state: { kind: 'forbidden' } } })).toMatchObject({
    view: { punches: null, state: { kind: 'forbidden' } },
  });
  expect(
    toDto({
      kind: 'approval',
      view: { request, requester, punches: null, state: { kind: 'decided', status: 'ACCEPTED', decidedByName: 'B', decidedAt: AT, retry: true, canReopen: false } },
    }),
  ).toMatchObject({ view: { state: { kind: 'decided', status: 'ACCEPTED', decidedByName: 'B', decidedAt: AT_ISO, retry: true } } });
});

test('approval: requester là Employee đầy đủ (handler đưa nguyên object vào) thì DTO chỉ còn 3 trường, không lộ PII', () => {
  const fullEmployee: Employee = {
    id: 'sp-1',
    personnelId: 'TNM001',
    fullName: 'A',
    email: 'tnm001@tenomad.test',
    unit: { id: 'UNIT-Ocean', name: 'Ocean' },
    role: 'Member',
    attendanceRequired: true,
    logworkRequired: true,
    active: true,
    startDate: DAY,
    endDate: null,
    unitHistory: 'x',
    shortName: null,
    clickUpSyncEnabled: false,
  };
  const dto = toDto({
    kind: 'approval',
    view: { request, requester: fullEmployee, punches: null, state: { kind: 'forbidden' } },
  });
  if (dto.kind !== 'approval') throw new Error('kind');
  expect(dto.view.requester).toEqual({ personnelId: 'TNM001', fullName: 'A', unit: 'Ocean' });
  expect(Object.keys(dto.view.requester).sort()).toEqual(['fullName', 'personnelId', 'unit']);
  expect(JSON.stringify(dto)).not.toContain('tnm001@tenomad.test');
});

test('exportReady và notice đi qua nguyên vẹn', () => {
  expect(toDto({ kind: 'exportReady', month: '2026-12', url: '/x.xlsx' })).toEqual({ kind: 'exportReady', month: '2026-12', url: '/x.xlsx' });
  expect(toDto({ kind: 'notice', title: 't', lines: ['a', 'b'] })).toEqual({ kind: 'notice', title: 't', lines: ['a', 'b'] });
});

test('kết quả toDto là JSON thuần: không còn Date ở bất kỳ đâu', () => {
  const view: View = {
    kind: 'checkIn',
    view: {
      personnelId: 'TNM001',
      workDate: DAY,
      shift: 'MORNING',
      state: { kind: 'done', inAt: AT, late: { kind: 'none' }, outAt: LATER, note: null, acceptsNote: false },
    },
  };
  const dto: ViewDto = toDto(view);
  expect(JSON.parse(JSON.stringify(dto))).toEqual(dto);
});

test('toActionDto: view và message', () => {
  const view: ActionResult = { kind: 'view', view: { kind: 'notice', title: 't', lines: [] } };
  expect(toActionDto(view)).toEqual({ kind: 'view', view: { kind: 'notice', title: 't', lines: [] } });
  expect(toActionDto({ kind: 'message', text: 'xong' })).toEqual({ kind: 'message', text: 'xong' });
  expect(
    toActionDto({
      kind: 'view',
      view: { kind: 'checkOut', view: { personnelId: 'T', workDate: DAY, shift: 'AFTERNOON', logworkEditor: null, state: { kind: 'done', outAt: AT, note: null } } },
    }),
  ).toMatchObject({ view: { view: { state: { outAt: AT_ISO } } } });
});

test('contract và model cùng tập trạng thái đơn', () => {
  expectTypeOf<RequestStatusDto>().toEqualTypeOf<RequestStatus>();
});
