import { ACTION_VERBS, type ActionRequestDto } from '@hr-portal/contract';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { parseActionData, type ActionData, type ActionDataInput } from './action-data.js';

/** `parsed`: trường mà parse đổi kiểu (vd `version` thành số). */
const samples: Record<string, { data: Record<string, unknown>; required: string; parsed?: Record<string, unknown> }> = {
  punch: {
    data: { personnelId: 'TNM001', workDate: '2026-12-07', card: 'CHECK_IN', shift: 'MORNING', choice: 'confirm' },
    required: 'choice',
  },
  lateReason: { data: { personnelId: 'TNM001', workDate: '2026-12-07', shift: 'MORNING', reason: 'kẹt xe' }, required: 'shift' },
  decide: {
    data: { requestId: 'REQ-1', decision: 'pending', note: '', from: 'approval', version: '0' },
    required: 'version',
    parsed: { version: 0 },
  },
  reopen: { data: { requestId: 'REQ-1', reason: 'thêm thông tin', version: '2' }, required: 'version', parsed: { version: 2 } },
  proxy: {
    data: { mode: 'one', personnelId: 'TNM001', slot: 'inMorning', workDate: '2026-12-07', time: '08:00', reason: 'lỗi mạng' },
    required: 'slot',
  },
  removePunch: {
    data: { personnelId: 'TNM001', slot: 'outMorning', workDate: '2026-12-07', reason: 'chấm nhầm slot' },
    required: 'slot',
  },
};

describe('parseActionData', () => {
  for (const [verb, { data, required, parsed }] of Object.entries(samples)) {
    test(`${verb}: nhận data mẫu`, () => {
      expect(parseActionData(verb, data)).toMatchObject({ ...data, ...parsed, verb });
    });

    test(`${verb}: thiếu ${required} thì null`, () => {
      const rest = { ...data };
      delete rest[required];
      expect(parseActionData(verb, rest)).toBeNull();
    });
  }

  test('version không phải số nguyên không âm thì null', () => {
    for (const version of ['', '-1', '1.5', 'abc']) {
      expect(parseActionData('decide', { ...samples.decide!.data, version })).toBeNull();
    }
  });

  test('ngày không tồn tại thì null', () => {
    expect(parseActionData('punch', { ...samples.punch!.data, workDate: '2026-02-30' })).toBeNull();
  });

  test('giờ sai định dạng thì null', () => {
    expect(parseActionData('proxy', { ...samples.proxy!.data, time: '8:00' })).toBeNull();
  });

  test('ô nhập thiếu thì coi là chuỗi rỗng', () => {
    const a = parseActionData('lateReason', { personnelId: 'TNM001', workDate: '2026-12-07', shift: 'MORNING' });
    expect(a).toMatchObject({ reason: '' });
  });

  test('punch với lựa chọn early, forgot, actual đã gỡ thì null', () => {
    for (const choice of ['early', 'forgot', 'actual']) {
      expect(parseActionData('punch', { ...samples.punch!.data, choice })).toBeNull();
    }
  });

  test('punch Check-out nhận dòng logwork đang gõ của form: link tách theo dòng', () => {
    const data = { ...samples.punch!.data, card: 'CHECK_OUT', category: 'Dev', content: 'Làm API', links: 'https://a.b\n\nhttps://c.d', detail: 'Chi tiết' };
    expect(parseActionData('punch', data)).toMatchObject({ category: 'Dev', content: 'Làm API', links: ['https://a.b', 'https://c.d'], detail: 'Chi tiết' });
  });

  test('proxy không chọn người thì null', () => {
    const p = parseActionData('proxy', { ...samples.proxy!.data, mode: 'all', personnelId: '' });
    expect(p).toMatchObject({ personnelId: null });
  });

  test('verb lạ hoặc đã gỡ thì null', () => {
    expect(parseActionData('foo', {})).toBeNull();
    expect(parseActionData('recheckLogwork', { personnelId: 'TNM001', workDate: '2026-12-07' })).toBeNull();
  });

  test('data không phải object thì null', () => {
    expect(parseActionData('punch', 'abc')).toBeNull();
  });
});

// Kiểm bằng `pnpm typecheck`: schema và contract không được lệch nhau.
describe('schema khớp contract', () => {
  test('mọi payload contract cho phép thì schema nhận', () => {
    expectTypeOf<ActionRequestDto>().toExtend<ActionDataInput>();
  });

  test('tập verb của ActionData bằng tập ACTION_VERBS', () => {
    expectTypeOf<ActionData['verb']>().toEqualTypeOf<(typeof ACTION_VERBS)[number]>();
  });
});
