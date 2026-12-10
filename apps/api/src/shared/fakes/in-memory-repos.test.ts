import { beforeEach, describe, expect, test } from 'vitest';
import { recordIdOf, type AttendanceRecord } from '../model/attendance.js';
import type { CardLogEntry } from '../model/bot-state.js';
import type { Employee } from '../model/employee.js';
import { requestIdOf, type NewHrRequest } from '../model/request.js';
import { parseLocalDate, type LocalDate } from '../time.js';
import { FakeClock } from './fake-clock.js';
import { createInMemoryRepos, type InMemoryRepos } from './in-memory-repos.js';

const d = parseLocalDate;

function record(date: LocalDate, personnelId: string, patch: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return {
    recordId: recordIdOf(date, personnelId),
    workDate: date,
    personnelId,
    fullName: 'Nguyễn Văn A',
    unit: { id: 'UNIT-Ocean', name: 'Ocean' },
    inMorning: null,
    outMorning: null,
    inAfternoon: null,
    outAfternoon: null,
    shift1Status: null,
    shift2Status: null,
    dailyCode: null,
    lateMinutes: 0,
    earlyMinutes: 0,
    shortfallMinutes: 0,
    isCompensated: false,
    logworkStatus: null,
    clickUpTasks: null,
    sourceAudit: [],
    flags: [],
    punchOrigins: {},
    punchNotes: {},
    ...patch,
  };
}

function request(patch: Partial<NewHrRequest> = {}): NewHrRequest {
  return {
    type: 'NO_LOGWORK',
    personnelId: 'TNM001',
    workDate: d('2026-12-07'),
    shift: null,
    reason: 'Release',
    note: null,
    status: 'Chờ duyệt',
    approver: 'TNM010',
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    ...patch,
  };
}

const employee: Omit<Employee, 'id'> = {
  personnelId: 'TNM001',
  fullName: 'Nguyễn Văn A',
  email: 'a@tenomad.com',
  unit: { id: 'UNIT-Ocean', name: 'Ocean' },
  role: 'Member',
  attendanceRequired: true,
  logworkRequired: true,
  active: true,
  startDate: d('2025-01-01'),
  endDate: null,
  unitHistory: null,
  shortName: null,
  clickUpSyncEnabled: false,
};

let clock: FakeClock;
let repos: InMemoryRepos;

beforeEach(() => {
  clock = new FakeClock(new Date('2026-12-07T01:00:00Z'));
  repos = createInMemoryRepos(clock);
});

describe('employees, leaves, holidays', () => {
  test('seed rồi đọc lại đúng dữ liệu; update và remove có tác dụng', async () => {
    const [created] = repos.employees.seed([employee]);
    expect(await repos.employees.list()).toEqual([{ ...employee, id: created!.id }]);

    repos.employees.update(created!.id, { unit: { id: 'UNIT-Pixel', name: 'Pixel' } });
    expect((await repos.employees.list())[0]!.unit).toEqual({ id: 'UNIT-Pixel', name: 'Pixel' });

    repos.employees.remove(created!.id);
    expect(await repos.employees.list()).toEqual([]);
  });

  test('listInRange lấy cả hai đầu và đọc lại đủ mọi trường', async () => {
    const leaves = repos.leaves.seed([
      { personnelId: 'TNM001', date: d('2026-11-30'), type: 'P', half: 'FULL_DAY' },
      { personnelId: 'TNM001', date: d('2026-12-01'), type: 'Ô', half: 'MORNING' },
      { personnelId: 'TNM002', date: d('2026-12-31'), type: 'KL', half: 'AFTERNOON' },
      { personnelId: 'TNM001', date: d('2027-01-01'), type: 'P', half: 'FULL_DAY' },
    ]);
    expect(await repos.leaves.listInRange(d('2026-12-01'), d('2026-12-31'))).toEqual([
      { id: leaves[1]!.id, personnelId: 'TNM001', date: '2026-12-01', type: 'Ô', half: 'MORNING' },
      { id: leaves[2]!.id, personnelId: 'TNM002', date: '2026-12-31', type: 'KL', half: 'AFTERNOON' },
    ]);

    const holidays = repos.holidays.seed([
      { date: d('2026-12-31'), name: 'Cuối năm' },
      { date: d('2027-01-01'), name: 'Tết Dương lịch' },
      { date: d('2027-01-02'), name: 'Nghỉ bù' },
    ]);
    expect(await repos.holidays.listInRange(d('2027-01-01'), d('2027-01-01'))).toEqual([
      { id: holidays[1]!.id, date: '2027-01-01', name: 'Tết Dương lịch' },
    ]);
  });

  test('sửa object vừa đọc hoặc đã seed không đổi dữ liệu lưu', async () => {
    const input = { ...employee };
    repos.employees.seed([input]);
    input.fullName = 'Đã sửa';
    const [read] = await repos.employees.list();
    read!.fullName = 'Đã sửa';
    expect((await repos.employees.list())[0]!.fullName).toBe('Nguyễn Văn A');
  });
});

describe('attendance', () => {
  const date = d('2026-12-07');
  const id = recordIdOf(date, 'TNM001');

  test('ghi rồi đọc lại đúng, kể cả Date và mảng', async () => {
    const r = record(date, 'TNM001', {
      inMorning: new Date('2026-12-07T01:03:00Z'),
      sourceAudit: ['Tự bấm Teams'],
    });
    await repos.attendance.mutate(id, () => r);
    expect(await repos.attendance.get(id)).toEqual(r);
  });

  test('listInRange đọc lại đủ mọi trường', async () => {
    const inRange = record(d('2026-12-01'), 'TNM002', {
      inMorning: new Date('2026-12-01T01:20:00Z'),
      outMorning: new Date('2026-12-01T05:00:00Z'),
      inAfternoon: new Date('2026-12-01T06:00:00Z'),
      outAfternoon: new Date('2026-12-01T10:30:00Z'),
      shift1Status: 'Muộn',
      shift2Status: 'Đúng giờ',
      dailyCode: 'X',
      lateMinutes: 20,
      earlyMinutes: 0,
      shortfallMinutes: 5,
      isCompensated: true,
      logworkStatus: 'Có',
      clickUpTasks: '09:00 Dev',
      sourceAudit: ['Tự bấm Teams', 'ADMIN_PROXY'],
      flags: ['AUTO_OUT_MORNING'],
    });
    await repos.attendance.mutate(inRange.recordId, () => inRange);
    await repos.attendance.mutate(recordIdOf(d('2026-11-30'), 'TNM002'), () => record(d('2026-11-30'), 'TNM002'));
    expect(await repos.attendance.listInRange(d('2026-12-01'), d('2026-12-31'))).toEqual([inRange]);
  });

  test('lượt mutate gọi trong lúc fn của lượt khác cùng bản ghi đang chạy thì chờ lượt đó ghi xong', async () => {
    // fn là hàm đồng bộ và thân mutate không có await, nên lượt gọi từ bên ngoài không chen được vào
    // giữa lúc đọc và lúc ghi, kể cả khi không có hàng đợi. Chỗ chen được duy nhất là lượt gọi từ bên
    // trong fn: không có hàng đợi thì nó chạy ngay trên dữ liệu cũ rồi bị lượt ngoài ghi đè.
    const seen: (number | null)[] = [];
    const bump = (cur: AttendanceRecord | null): AttendanceRecord => {
      seen.push(cur ? cur.lateMinutes : null);
      const base = cur ?? record(date, 'TNM001');
      return { ...base, lateMinutes: base.lateMinutes + 1 };
    };
    const inner: Promise<AttendanceRecord>[] = [];
    await repos.attendance.mutate(id, (cur) => {
      for (let i = 0; i < 24; i++) inner.push(repos.attendance.mutate(id, bump));
      return bump(cur);
    });
    await Promise.all(inner);
    expect((await repos.attendance.get(id))!.lateMinutes).toBe(25);
    // Lượt ngoài thấy bản ghi trống; mỗi lượt sau thấy đúng kết quả của lượt trước.
    expect(seen).toEqual([null, ...Array.from({ length: 24 }, (_, i) => i + 1)]);
  });

  test('25 lượt song song vào 25 bản ghi tạo đủ 25 bản ghi', async () => {
    await Promise.all(
      Array.from({ length: 25 }, (_, i) => {
        const pid = `TNM${String(i).padStart(3, '0')}`;
        return repos.attendance.mutate(recordIdOf(date, pid), () => record(date, pid));
      }),
    );
    expect(await repos.attendance.listInRange(date, date)).toHaveLength(25);
  });

  test('fn ném lỗi thì bản ghi giữ nguyên và lượt sau vẫn chạy', async () => {
    await repos.attendance.mutate(id, () => record(date, 'TNM001', { lateMinutes: 5 }));
    await expect(
      repos.attendance.mutate(id, () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await repos.attendance.get(id))!.lateMinutes).toBe(5);
    const next = await repos.attendance.mutate(id, (cur) => ({ ...cur!, lateMinutes: 6 }));
    expect(next.lateMinutes).toBe(6);
  });

  test('fn sửa thẳng current không làm đổi dữ liệu lưu', async () => {
    await repos.attendance.mutate(id, () => record(date, 'TNM001'));
    await expect(
      repos.attendance.mutate(id, (cur) => {
        cur!.lateMinutes = 99;
        throw new Error('bỏ ngang');
      }),
    ).rejects.toThrow();
    expect((await repos.attendance.get(id))!.lateMinutes).toBe(0);
  });

  test('fn trả về RecordID khác thì bị từ chối', async () => {
    await expect(
      repos.attendance.mutate(id, () => record(date, 'TNM002')),
    ).rejects.toThrow();
  });
});

describe('requests', () => {
  test('create, get, listInRange và mutate đọc lại đủ mọi trường', async () => {
    const input = request({
      type: 'LATE_GRACE',
      shift: 'MORNING',
      reason: 'Kẹt xe',
      note: 'Ghi chú',
      submitDeadline: new Date('2026-12-08T10:00:00Z'),
    });
    const expected = {
      ...input,
      requestId: requestIdOf('LATE_GRACE', d('2026-12-07'), 'TNM001', 'MORNING'),
      createdAt: new Date('2026-12-07T01:00:00Z'),
      version: 0,
      absence: null,
    };
    expect(await repos.requests.create(input)).toEqual(expected);
    expect(await repos.requests.get(expected.requestId)).toEqual(expected);
    expect(await repos.requests.listInRange(d('2026-12-07'), d('2026-12-07'))).toEqual([expected]);
    expect(await repos.requests.get('REQ-khong-co')).toBeNull();

    clock.advance(60_000);
    const decided = { ...expected, status: 'Đã duyệt' as const, decidedBy: 'TNM010', decidedAt: clock.now() };
    expect(await repos.requests.mutate(expected.requestId, () => decided)).toEqual(decided);
    expect(await repos.requests.get(expected.requestId)).toEqual(decided);
  });

  test('create trùng mã đơn trả đúng đơn đã có', async () => {
    const first = await repos.requests.create(request({ type: 'NO_LOGWORK' }));
    clock.advance(60_000);
    const second = await repos.requests.create(request({ type: 'NO_LOGWORK', reason: 'khác' }));
    expect(second).toEqual(first);
    expect(await repos.requests.listInRange(d('2026-12-07'), d('2026-12-07'))).toHaveLength(1);
  });

  test('đơn bị từ chối thì create lại vẫn trả đơn cũ', async () => {
    const created = await repos.requests.create(request());
    const rejected = await repos.requests.mutate(created.requestId, (r) => ({
      ...r,
      status: 'Từ chối',
      decidedBy: 'TNM010',
      decidedAt: clock.now(),
    }));
    expect(await repos.requests.create(request({ reason: 'khác' }))).toEqual(rejected);
  });

  test('đơn NO_LOGWORK bị từ chối thì create lại vẫn trả đơn cũ', async () => {
    const created = await repos.requests.create(request({ type: 'NO_LOGWORK' }));
    await repos.requests.mutate(created.requestId, (r) => ({ ...r, status: 'Từ chối' }));
    const again = await repos.requests.create(request({ type: 'NO_LOGWORK' }));
    expect(again.status).toBe('Từ chối');
  });

  test('mutate đơn không tồn tại thì reject', async () => {
    await expect(repos.requests.mutate('REQ-x', (r) => r)).rejects.toThrow();
  });
});

describe('adjustment logs', () => {
  test('lọc theo ngày giờ VN của thời điểm ghi và đọc lại đủ mọi trường', async () => {
    const auto = {
      at: new Date('2026-12-06T17:00:00Z'),
      actor: 'TNM020',
      subject: 'TNM001',
      source: 'ADMIN_PROXY' as const,
      recordId: 'ATT-20261207-TNM001',
      field: 'OutMorning',
      oldValue: null,
      newValue: '2026-12-07T05:00:00.000Z',
      reason: null,
    };
    const proxy = {
      at: new Date('2026-12-07T16:59:00Z'),
      actor: 'TNM010',
      subject: 'TNM002',
      source: 'ADMIN_PROXY' as const,
      recordId: 'ATT-20261207-TNM002',
      field: 'InMorning',
      oldValue: '2026-12-07T01:30:00.000Z',
      newValue: '2026-12-07T01:00:00.000Z',
      reason: 'Quên bấm',
    };
    await repos.logs.append([{ ...auto, at: new Date('2026-12-06T16:59:00Z') }, auto, proxy]);
    await repos.logs.append([{ ...proxy, at: new Date('2026-12-07T17:00:00Z') }]);
    const logs = await repos.logs.listInRange(d('2026-12-07'), d('2026-12-07'));
    expect(logs).toEqual([
      { ...auto, id: expect.any(String) as string },
      { ...proxy, id: expect.any(String) as string },
    ]);
    expect(logs[0]!.id).not.toBe(logs[1]!.id);
  });
});

describe('bot state', () => {
  const card: Omit<CardLogEntry, 'updatedAt'> = {
    key: 'CARD-2026-12-07-CHECK_IN-MORNING-TNM001',
    workDate: d('2026-12-07'),
    cardKind: 'CHECK_IN',
    status: 'Đang gửi',
    target: { kind: 'person', personnelId: 'TNM001' },
    intent: { kind: 'CHECK_IN', workDate: d('2026-12-07'), shift: 'MORNING' },
    conversationId: null,
    activityId: null,
    error: null,
  };

  test('putCard cùng key ghi đè, giữ trạng thái mới nhất', async () => {
    await repos.botState.putCard(card);
    clock.advance(1_000);
    await repos.botState.putCard({ ...card, status: 'Đã gửi', activityId: 'act-1' });
    const cards = await repos.botState.listCards(d('2026-12-07'));
    expect(cards).toEqual([
      { ...card, status: 'Đã gửi', activityId: 'act-1', updatedAt: new Date('2026-12-07T01:00:01.000Z') },
    ]);
    expect(await repos.botState.getCard(card.key)).toEqual(cards[0]);
    expect(await repos.botState.getCard('CARD-khong-co')).toBeNull();
  });
});
