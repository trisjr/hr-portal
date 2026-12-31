// Bộ test hành vi dùng chung: chạy trên fake in-memory và trên repo Postgres thật.
// Chỉ dùng API của port, nên cùng một ca test chứng minh hai bản cài khớp nhau.
import { describe, expect, test } from 'vitest';
import type { FakeClock } from '../../shared/fakes/fake-clock.js';
import { recordIdOf, type AttendanceRecord } from '../../shared/model/attendance.js';
import type { CardLogEntry } from '../../shared/model/bot-state.js';
import type { ClickUpArchive, ClickUpUserLink } from '../../shared/model/clickup-archive.js';
import type { Employee } from '../../shared/model/employee.js';
import type { LateReminderSend, NewLateReminderSend } from '../../shared/model/late-reminder.js';
import type { Holiday, Leave } from '../../shared/model/leave.js';
import type { LogworkProject, LogworkDraft, LogworkEntry } from '../../shared/model/logwork.js';
import type { NewHrRequest } from '../../shared/model/request.js';
import { ExportNameConflictError, type ExportStore } from '../../shared/ports/export-store.js';
import type {
  AdjustmentLogRepo,
  AttendanceRepo,
  BotStateRepo,
  ClickUpArchiveRepo,
  ClickUpUserLinkRepo,
  EmployeeRepo,
  HolidayRepo,
  HolidayWriter,
  LateReminderSendRepo,
  LeaveRepo,
  LogworkProjectRepo,
  LogworkDraftRepo,
  LogworkEntryRepo,
  NotificationRepo,
  RequestRepo,
  SwapWorkdayRepo,
  SwapWorkdayWriter,
  TimesheetHashRepo,
  UnitRepo,
} from '../../shared/ports/repos.js';
import { newEmployee } from '../../shared/testing/fixtures.js';
import { parseLocalDate, type LocalDate } from '../../shared/time.js';

const d = parseLocalDate;

export interface ContractHarness {
  clock: FakeClock;
  attendance: AttendanceRepo;
  logs: AdjustmentLogRepo;
  requests: RequestRepo;
  employees: EmployeeRepo;
  leaves: LeaveRepo;
  holidays: HolidayRepo & HolidayWriter;
  swapWorkdays: SwapWorkdayRepo & SwapWorkdayWriter;
  botState: BotStateRepo;
  notifications: NotificationRepo;
  logworkEntries: LogworkEntryRepo;
  logworkDrafts: LogworkDraftRepo;
  logworkProjects: LogworkProjectRepo;
  units: UnitRepo;
  clickUpArchives: ClickUpArchiveRepo;
  clickUpUserLinks: ClickUpUserLinkRepo;
  timesheetHashes: TimesheetHashRepo;
  lateReminderSends: LateReminderSendRepo;
  exportStore: ExportStore;
  /** Nội dung file trong `HR_Exports`, đọc thẳng từ nơi lưu. */
  readExport(fileName: string): Uint8Array | undefined;
  /** Giả lập flow Power Automate ghi `Status = SENT` cho thông báo `key`. */
  markNotificationSent(key: string): void | Promise<void>;
  /** Giả lập HR nhập dữ liệu: phía fake gọi `seed`, phía Postgres ghi qua `HrDataWriter`. */
  seedEmployees(items: Omit<Employee, 'id'>[]): void | Promise<void>;
  seedLeaves(items: Omit<Leave, 'id'>[]): void | Promise<void>;
  seedHolidays(items: Omit<Holiday, 'id'>[]): void | Promise<void>;
}

export type ContractGroup =
  | 'reference'
  | 'attendance'
  | 'requests'
  | 'logs'
  | 'botState'
  | 'notifications'
  | 'logwork'
  | 'logworkDrafts'
  | 'logworkProjects'
  | 'units'
  | 'clickUpArchives'
  | 'clickUpUserLinks'
  | 'timesheetHashes'
  | 'lateReminderSends'
  | 'exports';

export const employee: Omit<Employee, 'id'> = newEmployee({
  personnelId: 'TNM001',
  fullName: 'Nguyễn Văn A',
  email: 'a@tenomad.com',
  startDate: d('2025-01-01'),
});

export function request(patch: Partial<NewHrRequest> = {}): NewHrRequest {
  return {
    type: 'NO_LOGWORK',
    personnelId: 'TNM001',
    workDate: d('2026-12-07'),
    shift: null,
    reason: 'Release',
    note: null,
    status: 'OPEN',
    approver: 'TNM010',
    decidedBy: null,
    decidedAt: null,
    submitDeadline: null,
    ...patch,
  };
}

export function record(date: LocalDate, personnelId: string, patch: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return {
    recordId: recordIdOf(date, personnelId),
    workDate: date,
    personnelId,
    fullName: 'Nguyễn Văn A',
    unit: null,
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

/** `only` giới hạn các nhóm được chạy (bản cài đang dựng dở); bỏ trống là chạy đủ. */
export function describeRepoContract(
  label: string,
  make: () => Promise<ContractHarness>,
  only?: ContractGroup[],
): void {
  const group = (name: ContractGroup, title: string, body: () => void) => {
    if (!only || only.includes(name)) describe(title, body);
  };

  group('reference', `${label}: employees, leaves, holidays`, () => {
    const base = employee;
    test('đọc lại đúng dữ liệu HR đã nhập, kể cả người không Active', async () => {
      const h = await make();
      const ocean = await h.units.add('Ocean');
      const employee = { ...base, unit: { id: ocean!.id, name: 'Ocean' }, shortName: 'TrisJr', clickUpSyncEnabled: true };
      const inactive = { ...employee, personnelId: 'TNM002', email: 'b@tenomad.com', active: false, endDate: d('2026-11-30'), shortName: null, clickUpSyncEnabled: false };
      const noUnit = { ...employee, personnelId: 'TNM003', email: 'c@tenomad.com', role: 'CEO' as const, unit: null, shortName: 'ceo.c' };
      await h.seedEmployees([employee, inactive, noUnit]);
      const got = await h.employees.list();
      expect(got).toEqual([employee, inactive, noUnit].map((e) => ({ ...e, id: expect.any(String) as string })));
    });

    test('listInRange của nghỉ phép và ngày lễ lấy cả hai đầu', async () => {
      const h = await make();
      await h.seedLeaves(
        ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01'].map((date) => ({
          personnelId: 'TNM001',
          date: d(date),
          type: 'Ô' as const,
          half: 'AFTERNOON' as const,
        })),
      );
      const leaves = await h.leaves.listInRange(d('2026-12-01'), d('2026-12-31'));
      expect(leaves.map((l) => l.date).sort()).toEqual(['2026-12-01', '2026-12-31']);
      expect(leaves[0]).toMatchObject({ personnelId: 'TNM001', type: 'Ô', half: 'AFTERNOON' });

      await h.seedHolidays([
        { date: d('2026-12-31'), name: 'Cuối năm' },
        { date: d('2027-01-01'), name: 'Tết Dương lịch' },
        { date: d('2027-01-02'), name: 'Nghỉ bù' },
      ]);
      const holidays = await h.holidays.listInRange(d('2027-01-01'), d('2027-01-01'));
      expect(holidays).toEqual([{ id: expect.any(String) as string, date: '2027-01-01', name: 'Tết Dương lịch' }]);
    });

    test('addDates thêm mỗi ngày một Ngày lễ cùng tên, đọc lại được', async () => {
      const h = await make();
      const added = await h.holidays.addDates([d('2027-02-16'), d('2027-02-17'), d('2027-02-18')], 'Tết');
      const days = ['2027-02-16', '2027-02-17', '2027-02-18'].map((date) => ({ id: expect.any(String) as string, date, name: 'Tết' }));
      expect(added).toEqual({ added: days });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect([...got].sort((a, b) => (a.date < b.date ? -1 : 1))).toEqual(days);
    });

    test('addDates có ngày đã là Ngày lễ: báo đúng các ngày trùng, không ghi ngày nào', async () => {
      const h = await make();
      await h.seedHolidays([
        { date: d('2027-02-17'), name: 'Nghỉ bù' },
        { date: d('2027-02-20'), name: 'Nghỉ công ty' },
      ]);
      const result = await h.holidays.addDates([d('2027-02-20'), d('2027-02-16'), d('2027-02-17'), d('2027-02-18')], 'Tết');
      expect(result).toEqual({ clash: 'holiday', dates: ['2027-02-17', '2027-02-20'] });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name]).sort()).toEqual([
        ['2027-02-17', 'Nghỉ bù'],
        ['2027-02-20', 'Nghỉ công ty'],
      ]);
    });

    test('renameDates đặt tên mới cho đúng các ngày đưa vào, giữ id; ngày khác không đổi', async () => {
      const h = await make();
      const seeded = await h.holidays.addDates([d('2027-02-16'), d('2027-02-17'), d('2027-02-18')], 'Tet');
      if (!('added' in seeded)) throw new Error('seed lỗi');
      const result = await h.holidays.renameDates([d('2027-02-17'), d('2027-02-16'), d('2027-02-17')], 'Tết');
      expect(result).toEqual({
        renamed: [
          { id: seeded.added[0]!.id, date: '2027-02-16', name: 'Tết' },
          { id: seeded.added[1]!.id, date: '2027-02-17', name: 'Tết' },
        ],
      });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name]).sort()).toEqual([
        ['2027-02-16', 'Tết'],
        ['2027-02-17', 'Tết'],
        ['2027-02-18', 'Tet'],
      ]);
    });

    test('renameDates có ngày không phải Ngày lễ: báo đúng các ngày đó, không đổi tên ngày nào', async () => {
      const h = await make();
      await h.seedHolidays([{ date: d('2027-02-16'), name: 'Tet' }]);
      const result = await h.holidays.renameDates([d('2027-02-18'), d('2027-02-16'), d('2027-02-17')], 'Tết');
      expect(result).toEqual({ missing: ['2027-02-17', '2027-02-18'] });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name])).toEqual([['2027-02-16', 'Tet']]);
    });

    test('deleteDates xóa đúng các ngày đưa vào; ngày khác còn nguyên', async () => {
      const h = await make();
      await h.holidays.addDates([d('2027-02-16'), d('2027-02-17'), d('2027-02-18')], 'Tết');
      const result = await h.holidays.deleteDates([d('2027-02-17'), d('2027-02-16'), d('2027-02-17')]);
      expect(result).toEqual({ deleted: ['2027-02-16', '2027-02-17'] });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name])).toEqual([['2027-02-18', 'Tết']]);
    });

    test('deleteDates có ngày không phải Ngày lễ: báo đúng các ngày đó, không xóa ngày nào', async () => {
      const h = await make();
      await h.seedHolidays([{ date: d('2027-02-16'), name: 'Tết' }]);
      const result = await h.holidays.deleteDates([d('2027-02-18'), d('2027-02-16'), d('2027-02-17')]);
      expect(result).toEqual({ missing: ['2027-02-17', '2027-02-18'] });
      const got = await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name])).toEqual([['2027-02-16', 'Tết']]);
    });

    test('Ngày làm thay: thêm, đọc theo khoảng (lấy cả hai đầu), đổi tên giữ id, xóa', async () => {
      const h = await make();
      const added = await h.swapWorkdays.addDate(d('2027-02-20'), 'Làm bù');
      expect(added).toEqual({ added: { id: expect.any(String) as string, date: '2027-02-20', name: 'Làm bù' } });
      if (!('added' in added)) throw new Error('thêm lỗi');
      await h.swapWorkdays.addDate(d('2027-02-27'), 'Làm bù 2');
      await h.swapWorkdays.addDate(d('2027-03-06'), 'Ngoài khoảng');
      const inRange = await h.swapWorkdays.listInRange(d('2027-02-20'), d('2027-02-27'));
      expect(inRange.map((x) => [x.date, x.name]).sort()).toEqual([
        ['2027-02-20', 'Làm bù'],
        ['2027-02-27', 'Làm bù 2'],
      ]);
      expect(await h.swapWorkdays.renameDate(d('2027-02-20'), 'Làm bù Tết')).toEqual({ ...added.added, name: 'Làm bù Tết' });
      expect(await h.swapWorkdays.renameDate(d('2027-02-21'), 'Không có')).toBeNull();
      expect(await h.swapWorkdays.deleteDate(d('2027-02-27'))).toBe(true);
      expect(await h.swapWorkdays.deleteDate(d('2027-02-27'))).toBe(false);
      const left = await h.swapWorkdays.listInRange(d('2027-01-01'), d('2027-12-31'));
      expect(left.map((x) => [x.date, x.name]).sort()).toEqual([
        ['2027-02-20', 'Làm bù Tết'],
        ['2027-03-06', 'Ngoài khoảng'],
      ]);
    });

    test('Ngày làm thay trùng ngày Ngày làm thay hoặc Ngày lễ: báo loại trùng, không ghi', async () => {
      const h = await make();
      await h.seedHolidays([{ date: d('2027-02-20'), name: 'Nghỉ công ty' }]);
      await h.swapWorkdays.addDate(d('2027-02-27'), 'Làm bù');
      expect(await h.swapWorkdays.addDate(d('2027-02-20'), 'Khác')).toEqual({ clash: 'holiday', dates: ['2027-02-20'] });
      expect(await h.swapWorkdays.addDate(d('2027-02-27'), 'Khác')).toEqual({ clash: 'swapWorkday', dates: ['2027-02-27'] });
      const got = await h.swapWorkdays.listInRange(d('2027-02-01'), d('2027-02-28'));
      expect(got.map((x) => [x.date, x.name])).toEqual([['2027-02-27', 'Làm bù']]);
    });

    test('addDates có ngày đã là Ngày làm thay: báo đúng các ngày đó, không ghi ngày nào', async () => {
      const h = await make();
      await h.swapWorkdays.addDate(d('2027-02-20'), 'Làm bù');
      await h.swapWorkdays.addDate(d('2027-02-21'), 'Làm bù CN');
      const result = await h.holidays.addDates([d('2027-02-21'), d('2027-02-19'), d('2027-02-20')], 'Nghỉ');
      expect(result).toEqual({ clash: 'swapWorkday', dates: ['2027-02-20', '2027-02-21'] });
      expect(await h.holidays.listInRange(d('2027-02-01'), d('2027-02-28'))).toEqual([]);
    });
  });

  group('attendance', `${label}: attendance`, () => {
    const date = d('2026-12-07');
    const id = recordIdOf(date, 'TNM001');

    test('ghi rồi đọc lại đúng, kể cả Date và mảng', async () => {
      const { attendance, units } = await make();
      const ocean = await units.add('Ocean');
      const r = record(date, 'TNM001', {
        unit: { id: ocean!.id, name: 'Ocean' },
        inMorning: new Date('2026-12-07T01:03:00Z'),
        shift1Status: 'LATE',
        dailyCode: '0.5X',
        lateMinutes: 3,
        isCompensated: true,
        logworkStatus: 'LOGGED',
        clickUpTasks: '09:00 Dev\n10:00 Test',
        sourceAudit: ['SELF', 'ADMIN_PROXY'],
        flags: ['AUTO_OUT_MORNING'],
        punchOrigins: {
          inMorning: { trigger: 'self', device: { ip: '2001:db8::1', userAgent: 'Mozilla/5.0 (iPhone)' } },
          outMorning: { trigger: 'self', device: { ip: 'unknown', userAgent: null } },
          inAfternoon: { trigger: 'proxy', device: null },
        },
      });
      expect(await attendance.mutate(id, () => r)).toEqual(r);
      expect(await attendance.get(id)).toEqual(r);
      expect(await attendance.get('ATT-khong-co')).toBeNull();
    });

    test('ghi chú mốc của từng mốc: ghi rồi đọc lại đúng', async () => {
      const { attendance } = await make();
      const r = record(date, 'TNM001', {
        inMorning: new Date('2026-12-07T01:40:00Z'),
        outMorning: new Date('2026-12-07T03:00:00Z'),
        punchNotes: { inMorning: 'Xe hỏng giữa đường', outMorning: 'Đi khám bệnh, "gấp"\nmai bù' },
      });
      await attendance.mutate(id, () => r);
      expect((await attendance.get(id))!.punchNotes).toEqual(r.punchNotes);
      expect((await attendance.listInRange(date, date))[0]!.punchNotes).toEqual(r.punchNotes);
    });

    test('listInRange lấy cả hai đầu', async () => {
      const { attendance } = await make();
      for (const day of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
        await attendance.mutate(recordIdOf(d(day), 'TNM001'), () => record(d(day), 'TNM001'));
      }
      const got = await attendance.listInRange(d('2026-12-01'), d('2026-12-31'));
      expect(got.map((r) => r.workDate).sort()).toEqual(['2026-12-01', '2026-12-31']);
    });

    test('25 lượt song song cùng bản ghi trong một instance không mất lượt nào', async () => {
      const { attendance } = await make();
      await Promise.all(
        Array.from({ length: 25 }, () =>
          attendance.mutate(id, (cur) => {
            const base = cur ?? record(date, 'TNM001');
            return { ...base, lateMinutes: base.lateMinutes + 1 };
          }),
        ),
      );
      expect((await attendance.get(id))!.lateMinutes).toBe(25);
    });

    test('fn ném lỗi thì bản ghi giữ nguyên và lượt sau vẫn chạy', async () => {
      const { attendance } = await make();
      await attendance.mutate(id, () => record(date, 'TNM001', { lateMinutes: 5 }));
      await expect(
        attendance.mutate(id, () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect((await attendance.get(id))!.lateMinutes).toBe(5);
      const next = await attendance.mutate(id, (cur) => ({ ...cur!, lateMinutes: 6 }));
      expect(next.lateMinutes).toBe(6);
    });

    test('fn sửa thẳng current không làm đổi dữ liệu lưu', async () => {
      const { attendance } = await make();
      await attendance.mutate(id, () => record(date, 'TNM001'));
      await expect(
        attendance.mutate(id, (cur) => {
          cur!.lateMinutes = 99;
          throw new Error('bỏ ngang');
        }),
      ).rejects.toThrow();
      expect((await attendance.get(id))!.lateMinutes).toBe(0);
    });

    test('fn trả về RecordID khác thì bị từ chối', async () => {
      const { attendance } = await make();
      await expect(attendance.mutate(id, () => record(date, 'TNM002'))).rejects.toThrow();
      expect(await attendance.get(id)).toBeNull();
    });
  });

  group('requests', `${label}: requests`, () => {
    test('create trùng mã đơn trả đúng đơn đã có', async () => {
      const { requests, clock } = await make();
      const first = await requests.create(request({ type: 'NO_LOGWORK' }));
      clock.advance(60_000);
      const second = await requests.create(request({ type: 'NO_LOGWORK', reason: 'khác' }));
      expect(second).toEqual(first);
      expect(first.createdAt).toEqual(new Date('2026-12-07T01:00:00Z'));
      expect(await requests.get(first.requestId)).toEqual(first);
      expect(await requests.listInRange(d('2026-12-07'), d('2026-12-07'))).toHaveLength(1);
    });

    test('đơn NO_LOGWORK bị từ chối thì create lại vẫn trả đơn cũ', async () => {
      const { requests } = await make();
      const created = await requests.create(request({ type: 'NO_LOGWORK' }));
      await requests.mutate(created.requestId, (r) => ({ ...r, status: 'REJECTED' }));
      const again = await requests.create(request({ type: 'NO_LOGWORK' }));
      expect(again.status).toBe('REJECTED');
    });

    test('lý do để trống đọc lại là chuỗi rỗng', async () => {
      const { requests } = await make();
      const created = await requests.create(request({ reason: '' }));
      expect(created.reason).toBe('');
      expect((await requests.get(created.requestId))!.reason).toBe('');
    });

    test('quyết định ca vắng ghi rồi đọc lại đúng; đơn mới chưa có quyết định', async () => {
      const { requests } = await make();
      const created = await requests.create(request({ type: 'ABSENT_SHIFT', shift: 'MORNING' }));
      expect(created.absence).toBeNull();
      const absence = { code: 'KL' as const, fullDay: true, ruleBreach: true };
      await requests.mutate(created.requestId, (r) => ({ ...r, status: 'ACCEPTED', absence }));
      expect((await requests.get(created.requestId))!.absence).toEqual(absence);
    });

    test('mutate đơn không tồn tại thì reject', async () => {
      const { requests } = await make();
      await expect(requests.mutate('REQ-x', (r) => r)).rejects.toThrow();
    });

    test('listInRange lấy cả hai đầu', async () => {
      const { requests } = await make();
      for (const day of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
        await requests.create(request({ workDate: d(day) }));
      }
      const got = await requests.listInRange(d('2026-12-01'), d('2026-12-31'));
      expect(got.map((r) => r.workDate).sort()).toEqual(['2026-12-01', '2026-12-31']);
    });
  });

  group('logs', `${label}: adjustment logs`, () => {
    test('lọc theo ngày giờ VN của thời điểm ghi', async () => {
      const { logs } = await make();
      const base = {
        actor: 'TNM020',
        subject: 'TNM001',
        source: 'ADMIN_PROXY' as const,
        recordId: 'ATT-20261207-TNM001',
        field: 'OutMorning',
        oldValue: null,
        newValue: '2026-12-07T05:00:00.000Z',
        reason: null,
      };
      await logs.append([
        { ...base, at: new Date('2026-12-06T16:59:00Z') },
        { ...base, at: new Date('2026-12-06T17:00:00Z') },
        { ...base, at: new Date('2026-12-07T16:59:00Z') },
        { ...base, at: new Date('2026-12-07T17:00:00Z') },
      ]);
      const got = await logs.listInRange(d('2026-12-07'), d('2026-12-07'));
      expect(got.map((l) => l.at.toISOString()).sort()).toEqual([
        '2026-12-06T17:00:00.000Z',
        '2026-12-07T16:59:00.000Z',
      ]);
      expect(new Set(got.map((l) => l.id)).size).toBe(2);
    });
  });

  group('botState', `${label}: bot state`, () => {
    const card: Omit<CardLogEntry, 'updatedAt'> = {
      key: 'CARD-2026-12-07-CHECK_IN-MORNING-TNM001',
      workDate: d('2026-12-07'),
      cardKind: 'CHECK_IN',
      status: 'SENDING',
      target: { kind: 'person', personnelId: 'TNM001' },
      intent: { kind: 'CHECK_IN', workDate: d('2026-12-07'), shift: 'MORNING' },
      conversationId: null,
      activityId: null,
      error: null,
    };

    test('putCard cùng key ghi đè, giữ trạng thái mới nhất', async () => {
      const { botState, clock } = await make();
      await botState.putCard(card);
      clock.advance(1_000);
      await botState.putCard({ ...card, status: 'SENT', conversationId: 'a:1', activityId: 'act-1' });
      const cards = await botState.listCards(d('2026-12-07'));
      expect(cards).toHaveLength(1);
      expect(cards[0]).toEqual({
        ...card,
        status: 'SENT',
        conversationId: 'a:1',
        activityId: 'act-1',
        updatedAt: new Date('2026-12-07T01:00:01.000Z'),
      });
      expect(await botState.getCard(card.key)).toEqual(cards[0]);
      expect(await botState.getCard('CARD-khong-co')).toBeNull();
    });

    test('listCards chỉ trả thẻ của đúng ngày đó', async () => {
      const { botState } = await make();
      for (const day of ['2026-12-06', '2026-12-07', '2026-12-08']) {
        await botState.putCard({
          ...card,
          key: `CARD-${day}-CHECK_IN-MORNING-TNM001`,
          workDate: d(day),
          intent: { kind: 'CHECK_IN', workDate: d(day), shift: 'MORNING' },
        });
      }
      const cards = await botState.listCards(d('2026-12-07'));
      expect(cards.map((c) => c.key)).toEqual(['CARD-2026-12-07-CHECK_IN-MORNING-TNM001']);
    });

  });

  group('notifications', `${label}: notifications`, () => {
    const card = { type: 'AdaptiveCard', version: '1.5', body: [{ type: 'TextBlock', text: 'Chấm công ca sáng' }] };
    const notification = (day: string) => ({
      key: `CARD-${day}-CHECK_IN-MORNING-TNM001`,
      recipient: 'a@tenomad.com',
      kind: 'CHECK_IN' as const,
      target: 'user' as const,
      workDate: d(day),
      card,
    });

    test('enqueue tạo item QUEUED, giữ nguyên card', async () => {
      const { notifications } = await make();
      await notifications.enqueue(notification('2026-12-07'));
      const got = await notifications.listInRange(d('2026-12-07'), d('2026-12-07'));
      expect(got).toEqual([
        {
          ...notification('2026-12-07'),
          status: 'QUEUED',
          error: null,
          createdAt: new Date('2026-12-07T01:00:00Z'),
          updatedAt: new Date('2026-12-07T01:00:00Z'),
        },
      ]);
    });

    test('enqueue lại cùng key không ghi gì, kể cả card khác và sau khi flow đã gửi', async () => {
      const h = await make();
      const first = notification('2026-12-07');
      const otherCard = { ...card, body: [] };
      await h.notifications.enqueue(first);
      await h.notifications.enqueue({ ...first, card: otherCard });
      await h.markNotificationSent(first.key);
      h.clock.advance(60_000);
      await h.notifications.enqueue({ ...first, card: otherCard });
      const got = await h.notifications.listInRange(d('2026-12-07'), d('2026-12-07'));
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ card, status: 'SENT', updatedAt: new Date('2026-12-07T01:00:00Z') });
    });

    test('replaceCard thay thẻ và đưa item đã gửi về QUEUED; key chưa có thì false', async () => {
      const h = await make();
      const item = notification('2026-12-07');
      const otherCard = { ...card, body: [] };
      await h.notifications.enqueue(item);
      await h.markNotificationSent(item.key);
      expect(await h.notifications.replaceCard(item.key, otherCard)).toBe(true);
      expect(await h.notifications.replaceCard('CARD-khong-co', otherCard)).toBe(false);
      const got = await h.notifications.listInRange(d('2026-12-07'), d('2026-12-07'));
      expect(got).toEqual([expect.objectContaining({ key: item.key, card: otherCard, status: 'QUEUED', error: null })]);
    });

    test('listInRange lấy cả hai đầu', async () => {
      const { notifications } = await make();
      for (const day of ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']) {
        await notifications.enqueue(notification(day));
      }
      const got = await notifications.listInRange(d('2026-12-07'), d('2026-12-08'));
      expect(got.map((n) => n.workDate).sort()).toEqual(['2026-12-07', '2026-12-08']);
    });
  });

  group('logwork', `${label}: logwork entries`, () => {
    const day = d('2026-12-07');
    const line = (patch: Partial<Omit<LogworkEntry, 'lineId'>> = {}): Omit<LogworkEntry, 'lineId'> => ({
      personnelId: 'TNM001',
      workDate: day,
      project: 'HR Portal',
      addedAt: new Date('2026-12-07T03:00:00Z'),
      content: 'Viết test',
      links: ['https://github.com/tenomad/hr-portal/pull/1118'],
      detail: null,
      ...patch,
    });

    test('add trả dòng kèm lineId; listDay cùng giờ theo thứ tự thêm, chỉ của người đó ngày đó', async () => {
      const { logworkEntries } = await make();
      const first = await logworkEntries.add(line());
      expect(first).toEqual({ ...line(), lineId: expect.any(String) as string });
      await logworkEntries.add(line({ personnelId: 'TNM002', content: 'Người khác' }));
      await logworkEntries.add(line({ workDate: d('2026-12-08'), content: 'Ngày khác' }));
      const second = await logworkEntries.add(line({ project: 'Internal', content: 'Họp', links: [] }));
      expect(second.lineId).not.toBe(first.lineId);
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([first, second]);
      expect(await logworkEntries.listDay('TNM003', day)).toEqual([]);
    });

    test('update đổi các trường, giữ giờ và thứ tự', async () => {
      const { logworkEntries } = await make();
      const first = await logworkEntries.add(line({ content: 'Một' }));
      const second = await logworkEntries.add(line({ content: 'Hai' }));
      const fields = { project: 'Internal', content: 'Một, đã sửa', links: ['https://a.example.com', 'http://b.example.com/x'], detail: null };
      const updated = await logworkEntries.update(first, fields);
      expect(updated).toEqual({ ...first, ...fields });
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([{ ...first, ...fields }, second]);
    });

    test('update, remove với khóa của người khác, ngày khác hay lineId không có: null, false, không đổi gì', async () => {
      const { logworkEntries } = await make();
      const mine = await logworkEntries.add(line());
      const fields = { project: 'Internal', content: 'Sửa', links: [], detail: null };
      const wrongKeys = [
        { ...mine, personnelId: 'TNM002' },
        { ...mine, workDate: d('2026-12-08') },
        { ...mine, lineId: '999999' },
        { ...mine, lineId: 'abc' },
        { ...mine, lineId: '99999999999' },
        { ...mine, lineId: '' },
      ];
      for (const key of wrongKeys) {
        expect(await logworkEntries.update(key, fields)).toBeNull();
        expect(await logworkEntries.remove(key)).toBe(false);
      }
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([mine]);
    });

    test('Chi tiết lưu và đọc đúng khi thêm, sửa, sửa về null; giữ xuống dòng; dòng không có Chi tiết đọc ra null', async () => {
      const { logworkEntries } = await make();
      const detail = 'Bước 1: dựng API\nBước 2: viết test\n\nKết quả: xong';
      const withDetail = await logworkEntries.add(line({ detail }));
      const without = await logworkEntries.add(line({ content: 'Không chi tiết' }));
      expect(withDetail.detail).toBe(detail);
      expect(without.detail).toBeNull();
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([withDetail, without]);

      const edited = await logworkEntries.update(without, { project: 'HR Portal', content: 'Có chi tiết', links: [], detail: 'Mới' });
      expect(edited).toEqual({ ...without, content: 'Có chi tiết', links: [], detail: 'Mới' });
      const cleared = await logworkEntries.update(withDetail, { project: 'HR Portal', content: 'Viết test', links: [], detail: null });
      expect(cleared).toEqual({ ...withDetail, links: [], detail: null });
      // Không có `detail` (tab web cũ): giữ Chi tiết đang lưu.
      const kept = await logworkEntries.update(edited!, { project: 'HR Portal', content: 'Có chi tiết', links: [] });
      expect(kept).toEqual(edited);
      expect(await logworkEntries.listRange('TNM001', day, day)).toEqual([cleared, edited]);
      expect(await logworkEntries.listInRange(day, day)).toEqual(expect.arrayContaining([cleared, edited]));
    });

    test('remove xóa đúng dòng đó', async () => {
      const { logworkEntries } = await make();
      const first = await logworkEntries.add(line({ content: 'Một' }));
      const second = await logworkEntries.add(line({ content: 'Hai' }));
      expect(await logworkEntries.remove(first)).toBe(true);
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([second]);
      expect(await logworkEntries.remove(first)).toBe(false);
    });

    test('listRange: dòng của người đó trong khoảng (lấy cả hai đầu), theo ngày rồi thứ tự thêm', async () => {
      const { logworkEntries } = await make();
      const wednesday = await logworkEntries.add(line({ workDate: d('2026-12-09'), content: 'Thứ 4' }));
      const first = await logworkEntries.add(line({ content: 'Thứ 2, dòng 1' }));
      await logworkEntries.add(line({ workDate: d('2026-12-06'), content: 'Trước khoảng' }));
      await logworkEntries.add(line({ workDate: d('2026-12-10'), content: 'Sau khoảng' }));
      await logworkEntries.add(line({ personnelId: 'TNM002', content: 'Người khác' }));
      const second = await logworkEntries.add(line({ content: 'Thứ 2, dòng 2' }));
      expect(await logworkEntries.listRange('TNM001', day, d('2026-12-09'))).toEqual([first, second, wednesday]);
      expect(await logworkEntries.listRange('TNM003', day, d('2026-12-09'))).toEqual([]);
    });

    test('listInRange: dòng của mọi người trong khoảng (lấy cả hai đầu)', async () => {
      const { logworkEntries } = await make();
      const mine = await logworkEntries.add(line());
      const theirs = await logworkEntries.add(line({ personnelId: 'TNM002', workDate: d('2026-12-09') }));
      await logworkEntries.add(line({ workDate: d('2026-12-06') }));
      await logworkEntries.add(line({ workDate: d('2026-12-10') }));
      const twin = await logworkEntries.add(line());
      const got = await logworkEntries.listInRange(day, d('2026-12-09'));
      expect(got).toHaveLength(3);
      expect(got).toEqual(expect.arrayContaining([mine, theirs, twin]));
    });

    test('listDay, listRange theo giờ, không theo thứ tự thêm; cùng giờ thì theo thứ tự thêm', async () => {
      const { logworkEntries } = await make();
      const late = await logworkEntries.add(line({ addedAt: new Date('2026-12-07T09:00:00Z'), content: 'Chiều' }));
      const early = await logworkEntries.add(line({ addedAt: new Date('2026-12-07T02:00:00Z'), content: 'Sáng' }));
      const twin = await logworkEntries.add(line({ addedAt: new Date('2026-12-07T09:00:00Z'), content: 'Chiều, sau' }));
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([early, late, twin]);
      expect(await logworkEntries.listRange('TNM001', day, day)).toEqual([early, late, twin]);
    });

    test('dòng không kèm nguồn là dòng site: không token, không requestId', async () => {
      const { logworkEntries } = await make();
      const added = await logworkEntries.add(line());
      expect(await logworkEntries.originOf(added)).toEqual({ source: 'site', tokenId: null, requestId: null });
      expect(await logworkEntries.originOf({ ...added, personnelId: 'TNM002' })).toBeNull();
    });

    test('dòng MCP lưu token và requestId; tìm theo requestId chỉ trong dòng của người đó', async () => {
      const { logworkEntries } = await make();
      const origin = { source: 'mcp' as const, tokenId: '7', requestId: 'req-1' };
      const added = await logworkEntries.add(line(), origin);
      expect(await logworkEntries.originOf(added)).toEqual(origin);
      expect(await logworkEntries.findByRequestId('TNM001', 'req-1')).toEqual(added);
      expect(await logworkEntries.findByRequestId('TNM001', 'req-2')).toBeNull();
      expect(await logworkEntries.findByRequestId('TNM002', 'req-1')).toBeNull();
    });

    test('requestId không trùng trong dòng của một người; người khác dùng lại được', async () => {
      const { logworkEntries } = await make();
      const origin = { source: 'mcp' as const, tokenId: '7', requestId: 'req-1' };
      await logworkEntries.add(line(), origin);
      const theirs = await logworkEntries.add(line({ personnelId: 'TNM002' }), origin);
      expect(await logworkEntries.findByRequestId('TNM002', 'req-1')).toEqual(theirs);
      await expect(logworkEntries.add(line({ content: 'Lần hai' }), origin)).rejects.toThrow();
      expect(await logworkEntries.listDay('TNM001', day)).toHaveLength(1);
    });
  });

  group('logworkDrafts', `${label}: logwork drafts`, () => {
    const day = d('2026-12-07');
    let seq = 0;
    const draft = (patch: Partial<Omit<LogworkDraft, 'draftId'>> = {}): Omit<LogworkDraft, 'draftId'> => ({
      personnelId: 'TNM001',
      createdAt: new Date('2026-12-07T14:00:00Z'),
      project: 'HR Portal',
      content: 'Viết test',
      links: ['https://github.com/tenomad/hr-portal/pull/1118'],
      detail: null,
      tokenId: '7',
      requestId: `req-${++seq}`,
      ...patch,
    });

    test('add trả bản nháp kèm draftId không trùng id dòng logwork; list theo giờ tạo rồi thứ tự thêm, chỉ của người đó', async () => {
      const { logworkDrafts, logworkEntries } = await make();
      const line = await logworkEntries.add({
        personnelId: 'TNM001', workDate: day, addedAt: new Date('2026-12-07T03:00:00Z'), project: 'HR Portal', content: 'Dòng', links: [], detail: null,
      });
      const input = draft({ createdAt: new Date('2026-12-07T15:00:00Z'), content: 'Muộn' });
      const late = await logworkDrafts.add(input);
      expect(late).toEqual({ ...input, draftId: expect.any(String) as string });
      expect(late.draftId).not.toBe(line.lineId);
      const early = await logworkDrafts.add(draft({ createdAt: new Date('2026-12-07T13:00:00Z'), content: 'Sớm' }));
      const twin = await logworkDrafts.add(draft({ createdAt: new Date('2026-12-07T15:00:00Z'), content: 'Muộn, sau' }));
      const nextDay = await logworkDrafts.add(draft({ createdAt: new Date('2026-12-08T01:00:00Z'), content: 'Hôm sau' }));
      const earliest = await logworkDrafts.add(draft({ createdAt: new Date('2026-12-01T12:00:00Z'), content: 'Tuần trước' }));
      await logworkDrafts.add(draft({ personnelId: 'TNM002' }));
      expect(await logworkDrafts.list('TNM001')).toEqual([earliest, early, late, twin, nextDay]);
      expect(await logworkDrafts.list('TNM003')).toEqual([]);
      expect(await logworkEntries.listDay('TNM001', day)).toEqual([line]);
    });

    test('requestId: tìm chỉ trong bản nháp của người đó; trùng trong bản nháp của một người thì ném lỗi', async () => {
      const { logworkDrafts } = await make();
      const mine = await logworkDrafts.add(draft({ requestId: 'req-x' }));
      const theirs = await logworkDrafts.add(draft({ personnelId: 'TNM002', requestId: 'req-x' }));
      expect(await logworkDrafts.findByRequestId('TNM001', 'req-x')).toEqual(mine);
      expect(await logworkDrafts.findByRequestId('TNM002', 'req-x')).toEqual(theirs);
      expect(await logworkDrafts.findByRequestId('TNM001', 'req-y')).toBeNull();
      await expect(logworkDrafts.add(draft({ requestId: 'req-x', content: 'Lần hai' }))).rejects.toThrow();
      expect(await logworkDrafts.list('TNM001')).toEqual([mine]);
    });

    test('update đổi dự án, nội dung, link, giữ phần còn lại; khóa của người khác hay id không có thì null', async () => {
      const { logworkDrafts } = await make();
      const mine = await logworkDrafts.add(draft());
      const fields = { project: 'Internal', content: 'Đã sửa', links: ['https://a.example.com'], detail: null };
      for (const key of [{ ...mine, personnelId: 'TNM002' }, { ...mine, draftId: 'draft-999999' }, { ...mine, draftId: 'abc' }, { ...mine, draftId: '' }]) {
        expect(await logworkDrafts.update(key, fields)).toBeNull();
      }
      expect(await logworkDrafts.update(mine, fields)).toEqual({ ...mine, ...fields });
      expect(await logworkDrafts.list('TNM001')).toEqual([{ ...mine, ...fields }]);
    });

    test('Chi tiết của bản nháp lưu và đọc đúng khi thêm, sửa, sửa về null; giữ xuống dòng; bản nháp không có Chi tiết đọc ra null', async () => {
      const { logworkDrafts } = await make();
      const detail = 'Bước 1: dựng API\nBước 2: viết test\n\nKết quả: xong';
      const withDetail = await logworkDrafts.add(draft({ detail }));
      const without = await logworkDrafts.add(draft({ content: 'Không chi tiết' }));
      expect(withDetail.detail).toBe(detail);
      expect(without.detail).toBeNull();
      expect(await logworkDrafts.findByRequestId('TNM001', withDetail.requestId)).toEqual(withDetail);

      const edited = await logworkDrafts.update(without, { project: 'HR Portal', content: 'Có chi tiết', links: [], detail: 'Mới' });
      expect(edited).toEqual({ ...without, content: 'Có chi tiết', links: [], detail: 'Mới' });
      const cleared = await logworkDrafts.update(withDetail, { project: 'HR Portal', content: 'Viết test', links: [], detail: null });
      expect(cleared).toEqual({ ...withDetail, links: [], detail: null });
      expect(await logworkDrafts.list('TNM001')).toEqual([cleared, edited]);
    });

    test('remove lấy ra đúng bản nháp một lần: lần sau, khóa của người khác hay hai lượt cùng lúc chỉ một lượt được', async () => {
      const { logworkDrafts } = await make();
      const first = await logworkDrafts.add(draft({ content: 'Một' }));
      const second = await logworkDrafts.add(draft({ content: 'Hai' }));
      expect(await logworkDrafts.remove({ ...first, personnelId: 'TNM002' })).toBeNull();
      expect(await logworkDrafts.remove(first)).toEqual(first);
      expect(await logworkDrafts.remove(first)).toBeNull();
      expect(await logworkDrafts.findByRequestId('TNM001', first.requestId)).toBeNull();
      const both = await Promise.all([logworkDrafts.remove(second), logworkDrafts.remove(second)]);
      expect(both.filter((x) => x !== null)).toEqual([second]);
      expect(await logworkDrafts.list('TNM001')).toEqual([]);
    });
  });

  group('logworkProjects', `${label}: logwork projects`, () => {
    test('add thêm vào cuối, đang dùng; list theo thứ tự hiển thị', async () => {
      const { logworkProjects } = await make();
      expect(await logworkProjects.list()).toEqual([]);
      const a = (await logworkProjects.add('HR Portal')) as LogworkProject;
      const b = (await logworkProjects.add('Internal')) as LogworkProject;
      expect(a).toEqual({ id: expect.any(String) as string, name: 'HR Portal', active: true, code: null, description: null, chatId: null });
      expect(b.id).not.toBe(a.id);
      expect(await logworkProjects.list()).toEqual([a, b]);
    });

    test('add tên đã có (không phân biệt hoa thường, kể cả dự án ngừng dùng): duplicate-name, không thêm', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('HR Portal')) as LogworkProject;
      await logworkProjects.update(a.id, { active: false });
      expect(await logworkProjects.add('hr portal')).toBe('duplicate-name');
      expect(await logworkProjects.list()).toEqual([{ ...a, active: false }]);
    });

    test('update đổi tên, ngừng dùng, dùng lại; giữ thứ tự', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('HR Portal')) as LogworkProject;
      const b = (await logworkProjects.add('Internal')) as LogworkProject;
      expect(await logworkProjects.update(a.id, { name: 'HR Portal' })).toEqual({ ...a, name: 'HR Portal' });
      expect(await logworkProjects.update(a.id, { active: false })).toEqual({ ...a, name: 'HR Portal', active: false });
      expect(await logworkProjects.list()).toEqual([{ ...a, name: 'HR Portal', active: false }, b]);
      expect(await logworkProjects.update(a.id, { active: true })).toEqual({ ...a, name: 'HR Portal', active: true });
      expect(await logworkProjects.update(b.id, { name: 'INTERNAL' })).toEqual({ ...b, name: 'INTERNAL' });
    });

    test('update tên của dự án khác: duplicate-name; id không có: not-found; không đổi gì', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('HR Portal')) as LogworkProject;
      const b = (await logworkProjects.add('Internal')) as LogworkProject;
      expect(await logworkProjects.update(b.id, { name: 'hr portal' })).toBe('duplicate-name');
      for (const id of ['999999', 'abc', '', '99999999999']) {
        expect(await logworkProjects.update(id, { name: 'Khác' })).toBe('not-found');
      }
      expect(await logworkProjects.list()).toEqual([a, b]);
    });

    test('add kèm mã ClickUp; update đổi mã, xóa mã (null), không gửi mã thì giữ nguyên', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('Backend Development', { code: 'BE' })) as LogworkProject;
      expect(a).toEqual({
        id: expect.any(String) as string,
        name: 'Backend Development',
        active: true,
        code: 'BE',
        description: null,
        chatId: null,
      });
      expect(await logworkProjects.update(a.id, { active: false })).toEqual({ ...a, active: false });
      expect(await logworkProjects.update(a.id, { code: 'be dev' })).toEqual({ ...a, active: false, code: 'be dev' });
      expect(await logworkProjects.update(a.id, { code: null })).toEqual({ ...a, active: false, code: null });
      expect(await logworkProjects.list()).toEqual([{ ...a, active: false, code: null }]);
    });

    test('add kèm mô tả; update đổi mô tả, xóa mô tả (null), không gửi mô tả thì giữ nguyên tên, mã, trạng thái', async () => {
      const { logworkProjects } = await make();
      const description = 'Việc phía server: API, database, job.\nKhông gồm deploy.';
      const a = (await logworkProjects.add('Backend', { code: 'BE', description })) as LogworkProject;
      expect(a).toEqual({ id: expect.any(String) as string, name: 'Backend', active: true, code: 'BE', description, chatId: null });
      expect(await logworkProjects.update(a.id, { active: false })).toEqual({ ...a, active: false });
      expect(await logworkProjects.update(a.id, { description: 'Server' })).toEqual({ ...a, active: false, description: 'Server' });
      expect(await logworkProjects.update(a.id, { code: 'B' })).toEqual({ ...a, active: false, code: 'B', description: 'Server' });
      expect(await logworkProjects.update(a.id, { description: null })).toEqual({ ...a, active: false, code: 'B', description: null });
      expect(await logworkProjects.list()).toEqual([{ ...a, active: false, code: 'B', description: null }]);
      const b = (await logworkProjects.add('Internal', { description: 'Họp nội bộ' })) as LogworkProject;
      expect(b).toMatchObject({ code: null, description: 'Họp nội bộ' });
    });

    test('add kèm Nhóm dự án; update đổi, gỡ (null), không gửi thì giữ; hai dự án dùng chung một nhóm', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('Backend', { chatId: '19:a@thread.v2' })) as LogworkProject;
      const b = (await logworkProjects.add('Frontend', { chatId: '19:a@thread.v2' })) as LogworkProject;
      expect([a.chatId, b.chatId]).toEqual(['19:a@thread.v2', '19:a@thread.v2']);
      expect(await logworkProjects.update(a.id, { active: false })).toEqual({ ...a, active: false });
      expect(await logworkProjects.update(a.id, { chatId: '19:b@thread.v2' })).toEqual({ ...a, active: false, chatId: '19:b@thread.v2' });
      expect(await logworkProjects.update(a.id, { chatId: null })).toEqual({ ...a, active: false, chatId: null });
      expect(await logworkProjects.list()).toEqual([{ ...a, active: false, chatId: null }, b]);
    });

    test('nhiều dự án không có mã cùng tồn tại; mã của chính dự án đó đổi hoa thường được', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('A')) as LogworkProject;
      const b = (await logworkProjects.add('B', { code: null })) as LogworkProject;
      const c = (await logworkProjects.add('C', { code: 'cc' })) as LogworkProject;
      expect(await logworkProjects.update(c.id, { code: 'CC' })).toEqual({ ...c, code: 'CC' });
      expect(await logworkProjects.list()).toEqual([a, b, { ...c, code: 'CC' }]);
    });

    test('mã trùng mã ClickUp của dự án khác (không phân biệt hoa thường, kể cả ngừng dùng): duplicate-code, không đổi gì', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('Backend', { code: 'BE' })) as LogworkProject;
      await logworkProjects.update(a.id, { active: false });
      const b = (await logworkProjects.add('Frontend', { code: 'FE' })) as LogworkProject;
      expect(await logworkProjects.add('Bridge', { code: 'be' })).toBe('duplicate-code');
      expect(await logworkProjects.update(b.id, { code: 'Be' })).toBe('duplicate-code');
      expect(await logworkProjects.update(b.id, { name: 'Web', code: 'BE' })).toBe('duplicate-code');
      expect(await logworkProjects.add('backend', { code: 'X' })).toBe('duplicate-name');
      expect(await logworkProjects.list()).toEqual([{ ...a, active: false }, b]);
    });

    test('hai lượt ghi cùng lúc cùng một mã: chỉ một lượt được', async () => {
      const { logworkProjects } = await make();
      const added = await Promise.all([
        logworkProjects.add('A', { code: 'X' }),
        logworkProjects.add('B', { code: 'x' }),
      ]);
      expect(added.filter((r) => r === 'duplicate-code')).toHaveLength(1);
      const c = (await logworkProjects.add('C')) as LogworkProject;
      const d = (await logworkProjects.add('D')) as LogworkProject;
      const updated = await Promise.all([
        logworkProjects.update(c.id, { code: 'Y' }),
        logworkProjects.update(d.id, { code: 'y' }),
      ]);
      expect(updated.filter((r) => r === 'duplicate-code')).toHaveLength(1);
      const codes = (await logworkProjects.list()).map((x) => x.code?.toLowerCase() ?? '-');
      expect(codes.sort()).toEqual(['-', 'x', 'y']);
    });

    test('reorder đặt thứ tự theo ids; ids không đúng tập mọi dự án: false, không đổi gì', async () => {
      const { logworkProjects } = await make();
      const a = (await logworkProjects.add('A')) as LogworkProject;
      const b = (await logworkProjects.add('B')) as LogworkProject;
      const c = (await logworkProjects.add('C')) as LogworkProject;
      await logworkProjects.update(b.id, { active: false });
      const inactiveB = { ...b, active: false };
      expect(await logworkProjects.reorder([c.id, a.id, b.id])).toBe(true);
      expect(await logworkProjects.list()).toEqual([c, a, inactiveB]);
      for (const ids of [[a.id, b.id], [a.id, b.id, c.id, '999'], [a.id, a.id, b.id], [a.id, b.id, 'abc']]) {
        expect(await logworkProjects.reorder(ids)).toBe(false);
      }
      expect(await logworkProjects.list()).toEqual([c, a, inactiveB]);
      const d = (await logworkProjects.add('D')) as LogworkProject;
      expect(await logworkProjects.list()).toEqual([c, a, inactiveB, d]);
    });
  });

  group('units', `${label}: units`, () => {
    test('add trả Unit đang dùng; list theo tên', async () => {
      const { units } = await make();
      expect(await units.list()).toEqual([]);
      const ocean = await units.add('Ocean');
      const mountain = await units.add('Mountain');
      expect(ocean).toEqual({ id: expect.any(String) as string, name: 'Ocean', active: true, clickUpFolderId: null });
      expect(mountain!.id).not.toBe(ocean!.id);
      expect(await units.list()).toEqual([mountain, ocean]);
    });

    test('add tên đã có (không phân biệt hoa thường): null, không thêm', async () => {
      const { units } = await make();
      const ocean = await units.add('Ocean');
      expect(await units.add('OCEAN')).toBeNull();
      expect(await units.list()).toEqual([ocean]);
    });

    test('rename đổi tên, giữ id; nhân viên và bản ghi chấm công đọc ra tên mới', async () => {
      const h = await make();
      const ocean = (await h.units.add('Ocean'))!;
      await h.seedEmployees([{ ...employee, unit: { id: ocean.id, name: 'Ocean' } }]);
      const id = recordIdOf(d('2026-12-01'), 'TNM001');
      await h.attendance.mutate(id, () => record(d('2026-12-01'), 'TNM001', { unit: { id: ocean.id, name: 'Ocean' } }));
      expect(await h.units.rename(ocean.id, 'Deep Ocean')).toEqual({ ...ocean, name: 'Deep Ocean' });
      expect(await h.units.list()).toEqual([{ ...ocean, name: 'Deep Ocean' }]);
      expect((await h.employees.list())[0]!.unit).toEqual({ id: ocean.id, name: 'Deep Ocean' });
      expect((await h.attendance.get(id))!.unit).toEqual({ id: ocean.id, name: 'Deep Ocean' });
      expect((await h.attendance.listInRange(d('2026-12-01'), d('2026-12-01')))[0]!.unit!.name).toBe('Deep Ocean');
    });

    test('rename chỉ đổi hoa thường của chính Unit đó: được', async () => {
      const { units } = await make();
      const ocean = (await units.add('Ocean'))!;
      expect(await units.rename(ocean.id, 'OCEAN')).toEqual({ ...ocean, name: 'OCEAN' });
    });

    test('rename sang tên Unit khác (không phân biệt hoa thường): duplicate; id không có: not-found; không đổi gì', async () => {
      const { units } = await make();
      const ocean = (await units.add('Ocean'))!;
      const pixel = (await units.add('Pixel'))!;
      expect(await units.rename(pixel.id, 'ocean')).toBe('duplicate');
      for (const id of ['999999', 'abc', '', '99999999999']) {
        expect(await units.rename(id, 'Khác')).toBe('not-found');
      }
      expect(await units.list()).toEqual([ocean, pixel]);
    });

    test('setActive(false) khi Unit còn nhân viên Active: in-use, không đổi gì', async () => {
      const h = await make();
      const ocean = (await h.units.add('Ocean'))!;
      await h.seedEmployees([{ ...employee, unit: { id: ocean.id, name: 'Ocean' } }]);
      expect(await h.units.setActive(ocean.id, false)).toBe('in-use');
      expect(await h.units.list()).toEqual([ocean]);
    });

    test('setActive(false) khi Unit chỉ còn nhân viên không Active: ngừng dùng; setActive(true): dùng lại', async () => {
      const h = await make();
      const ocean = (await h.units.add('Ocean'))!;
      await h.seedEmployees([{ ...employee, active: false, unit: { id: ocean.id, name: 'Ocean' } }]);
      expect(await h.units.setActive(ocean.id, false)).toEqual({ ...ocean, active: false });
      expect(await h.units.list()).toEqual([{ ...ocean, active: false }]);
      expect(await h.units.setActive(ocean.id, true)).toEqual(ocean);
      expect(await h.units.list()).toEqual([ocean]);
    });

    test('setActive id không có: not-found', async () => {
      const { units } = await make();
      for (const id of ['999999', 'abc', '', '99999999999']) {
        expect(await units.setActive(id, false)).toBe('not-found');
      }
    });

    test('usedIds: Unit có nhân viên (mọi trạng thái) hoặc bản ghi chấm công', async () => {
      const h = await make();
      const [byActive, byInactive, byRecord] = await Promise.all(['A', 'B', 'C'].map(async (n) => (await h.units.add(n))!));
      await h.units.add('Unused');
      await h.seedEmployees([
        { ...employee, unit: { id: byActive!.id, name: 'A' } },
        { ...employee, personnelId: 'TNM002', email: 'b@tenomad.com', active: false, unit: { id: byInactive!.id, name: 'B' } },
      ]);
      const id = recordIdOf(d('2026-12-01'), 'TNM003');
      await h.attendance.mutate(id, () => record(d('2026-12-01'), 'TNM003', { unit: { id: byRecord!.id, name: 'C' } }));
      expect((await h.units.usedIds()).sort()).toEqual([byActive!.id, byInactive!.id, byRecord!.id].sort());
    });

    test('remove Unit chưa từng dùng: removed, không còn trong danh mục', async () => {
      const { units } = await make();
      const ocean = (await units.add('Ocean'))!;
      const pixel = (await units.add('Pixel'))!;
      expect(await units.remove(ocean.id)).toBe('removed');
      expect(await units.list()).toEqual([pixel]);
    });

    test('remove Unit có nhân viên không Active hoặc bản ghi chấm công: in-use, không xóa', async () => {
      const h = await make();
      const ocean = (await h.units.add('Ocean'))!;
      const pixel = (await h.units.add('Pixel'))!;
      await h.seedEmployees([{ ...employee, active: false, unit: { id: ocean.id, name: 'Ocean' } }]);
      const id = recordIdOf(d('2026-12-01'), 'TNM009');
      await h.attendance.mutate(id, () => record(d('2026-12-01'), 'TNM009', { unit: { id: pixel.id, name: 'Pixel' } }));
      expect(await h.units.remove(ocean.id)).toBe('in-use');
      expect(await h.units.remove(pixel.id)).toBe('in-use');
      expect(await h.units.list()).toEqual([ocean, pixel]);
    });

    test('remove id không có: not-found', async () => {
      const { units } = await make();
      for (const id of ['999999', 'abc', '', '99999999999']) {
        expect(await units.remove(id)).toBe('not-found');
      }
    });

    test('setClickUpFolder lưu rồi xóa Folder ClickUp; list đọc lại', async () => {
      const { units } = await make();
      const ocean = (await units.add('Ocean'))!;
      const pixel = (await units.add('Pixel'))!;
      expect(await units.setClickUpFolder(ocean.id, '901813005462')).toEqual({ ...ocean, clickUpFolderId: '901813005462' });
      expect(await units.list()).toEqual([{ ...ocean, clickUpFolderId: '901813005462' }, pixel]);
      expect(await units.setClickUpFolder(ocean.id, null)).toEqual(ocean);
      expect(await units.list()).toEqual([ocean, pixel]);
    });

    test('rename và setActive giữ Folder ClickUp', async () => {
      const { units } = await make();
      const ocean = (await units.add('Ocean'))!;
      await units.setClickUpFolder(ocean.id, '901813005462');
      expect(await units.rename(ocean.id, 'Biển')).toEqual({ ...ocean, name: 'Biển', clickUpFolderId: '901813005462' });
      expect(await units.setActive(ocean.id, false)).toEqual({ ...ocean, name: 'Biển', active: false, clickUpFolderId: '901813005462' });
      expect(await units.list()).toEqual([{ ...ocean, name: 'Biển', active: false, clickUpFolderId: '901813005462' }]);
    });

    test('setClickUpFolder id không có: not-found', async () => {
      const { units } = await make();
      for (const id of ['999999', 'abc', '', '99999999999']) {
        expect(await units.setClickUpFolder(id, '901813005462')).toBe('not-found');
      }
    });
  });

  group('clickUpArchives', `${label}: ClickUp archives`, () => {
    const w48 = { year: 2026, week: 48 };
    const archive = (patch: Partial<ClickUpArchive> = {}): ClickUpArchive => ({
      personnelId: 'TNM001',
      week: w48,
      project: 'MS',
      taskId: 'task-1',
      listId: 'list-1',
      url: 'https://app.clickup.com/t/task-1',
      closedAt: null,
      ...patch,
    });

    test('listWeek chỉ trả bản lưu của đúng người, đúng tuần', async () => {
      const { clickUpArchives } = await make();
      expect(await clickUpArchives.listWeek('TNM001', w48)).toEqual([]);
      const ms = archive();
      const internal = archive({ project: 'Internal', taskId: 'task-2', url: 'https://app.clickup.com/t/task-2' });
      await clickUpArchives.save(ms);
      await clickUpArchives.save(internal);
      await clickUpArchives.save(archive({ personnelId: 'TNM002', taskId: 'task-3' }));
      await clickUpArchives.save(archive({ week: { year: 2026, week: 49 }, taskId: 'task-4' }));
      await clickUpArchives.save(archive({ week: { year: 2027, week: 48 }, taskId: 'task-5' }));
      const got = await clickUpArchives.listWeek('TNM001', w48);
      expect([...got].sort((a, b) => a.taskId.localeCompare(b.taskId))).toEqual([ms, internal]);
    });

    test('save cùng người, tuần, dự án thì ghi đè task', async () => {
      const { clickUpArchives } = await make();
      await clickUpArchives.save(archive());
      const replaced = archive({ taskId: 'task-9', listId: 'list-2', url: 'https://app.clickup.com/t/task-9' });
      await clickUpArchives.save(replaced);
      expect(await clickUpArchives.listWeek('TNM001', w48)).toEqual([replaced]);
    });

    test('closedAt được lưu; ghi task mới thay task đã đóng thì closedAt về null', async () => {
      const { clickUpArchives } = await make();
      const closed = archive({ closedAt: new Date('2026-11-30T16:59:00Z') });
      await clickUpArchives.save(closed);
      expect(await clickUpArchives.listWeek('TNM001', w48)).toEqual([closed]);
      await clickUpArchives.save(archive({ taskId: 'task-9' }));
      expect(await clickUpArchives.listWeek('TNM001', w48)).toEqual([archive({ taskId: 'task-9' })]);
    });

    test('trạng thái sync: chưa có thì null; saveStatus ghi đè theo người và tuần', async () => {
      const { clickUpArchives } = await make();
      expect(await clickUpArchives.getStatus('TNM001', w48)).toBeNull();
      const failed = { personnelId: 'TNM001', week: w48, at: new Date('2026-11-27T16:59:00Z'), outcome: 'failed' as const, error: 'no sprint list' };
      await clickUpArchives.saveStatus(failed);
      await clickUpArchives.saveStatus({ ...failed, personnelId: 'TNM002', outcome: 'noFolder', error: null });
      expect(await clickUpArchives.getStatus('TNM001', w48)).toEqual(failed);
      const synced = { ...failed, at: new Date('2026-11-28T01:00:00Z'), outcome: 'synced' as const, error: null };
      await clickUpArchives.saveStatus(synced);
      expect(await clickUpArchives.getStatus('TNM001', w48)).toEqual(synced);
      expect(await clickUpArchives.getStatus('TNM001', { year: 2026, week: 49 })).toBeNull();
    });
  });

  group('clickUpUserLinks', `${label}: ClickUp user links`, () => {
    const link = (patch: Partial<ClickUpUserLink> = {}): ClickUpUserLink => ({
      personnelId: 'TNM001',
      email: 'A@Tenomad.com',
      clickUpUserId: '183',
      matchedAt: new Date('2026-12-07T01:00:00Z'),
      ...patch,
    });

    test('chưa lưu thì get trả null; save lưu theo người, save lại thì ghi đè; delete chỉ xóa của người đó', async () => {
      const { clickUpUserLinks } = await make();
      expect(await clickUpUserLinks.get('TNM001')).toBeNull();
      const other = link({ personnelId: 'TNM002', email: 'b@tenomad.com', clickUpUserId: '184' });
      await clickUpUserLinks.save(link());
      await clickUpUserLinks.save(other);
      expect(await clickUpUserLinks.get('TNM001')).toEqual(link());
      const replaced = link({ email: 'a.new@tenomad.com', clickUpUserId: '190', matchedAt: new Date('2026-12-08T02:00:00Z') });
      await clickUpUserLinks.save(replaced);
      expect(await clickUpUserLinks.get('TNM001')).toEqual(replaced);
      await clickUpUserLinks.delete('TNM001');
      expect(await clickUpUserLinks.get('TNM001')).toBeNull();
      expect(await clickUpUserLinks.get('TNM002')).toEqual(other);
      await clickUpUserLinks.delete('TNM001');
    });
  });

  group('timesheetHashes', `${label}: Bảng giờ hashes`, () => {
    test('get chỉ trả khóa đã lưu trong các khóa hỏi; save ghi đè theo khóa', async () => {
      const { timesheetHashes } = await make();
      expect(await timesheetHashes.get(['ATT-20261201-TNM001'])).toEqual(new Map());
      await timesheetHashes.save([
        { key: 'ATT-20261201-TNM001', hash: 'h1' },
        { key: 'ATT-20261201-TNM002', hash: 'h2' },
        { key: 'ATT-20261202-TNM001', hash: 'h3' },
      ]);
      expect(await timesheetHashes.get(['ATT-20261201-TNM001', 'ATT-20261202-TNM001', 'ATT-20261203-TNM001'])).toEqual(
        new Map([
          ['ATT-20261201-TNM001', 'h1'],
          ['ATT-20261202-TNM001', 'h3'],
        ]),
      );
      await timesheetHashes.save([{ key: 'ATT-20261201-TNM001', hash: 'h1b' }]);
      expect(await timesheetHashes.get(['ATT-20261201-TNM001', 'ATT-20261201-TNM002'])).toEqual(
        new Map([
          ['ATT-20261201-TNM001', 'h1b'],
          ['ATT-20261201-TNM002', 'h2'],
        ]),
      );
      await timesheetHashes.save([]);
      expect(await timesheetHashes.get([])).toEqual(new Map());
    });
  });

  group('lateReminderSends', `${label}: lượt gửi Mail nhắc đi muộn`, () => {
    const send = (patch: Partial<NewLateReminderSend> = {}): NewLateReminderSend => ({
      personnelId: 'TNM001',
      month: '2026-12',
      message: { to: 'a@example.com', cc: ['head@example.com'], subject: 'Tiêu đề', html: '<p>Mail</p>' },
      sentBy: 'TNM020',
      ...patch,
    });
    const seconds = (n: number) => n * 1000;
    /** Ghi một lượt phải được nhận. */
    async function started(repo: LateReminderSendRepo, s: NewLateReminderSend, lastSeenId: string | null = null): Promise<LateReminderSend> {
      const r = await repo.start(s, lastSeenId);
      if (!('started' in r)) throw new Error(`Bị từ chối: ${r.refused}`);
      return r.started;
    }

    test('lượt mới là SENDING kèm giờ bấm; finish ghi kết quả; chưa gửi ai thì latest rỗng', async () => {
      const { lateReminderSends: repo, clock } = await make();
      expect(await repo.latest('2026-12')).toEqual(new Map());
      const at = clock.now();

      const s = await started(repo, send());
      expect(s).toEqual({ id: s.id, personnelId: 'TNM001', at, result: 'SENDING' });
      expect(await repo.latest('2026-12')).toEqual(new Map([['TNM001', s]]));

      clock.advance(seconds(5));
      await repo.finish(s.id, 'SENT');
      expect(await repo.latest('2026-12')).toEqual(new Map([['TNM001', { ...s, result: 'SENT' }]]));
    });

    test('latest: lượt mới nhất của từng người, không lẫn người khác, tháng khác', async () => {
      const { lateReminderSends: repo } = await make();
      const failed = await started(repo, send());
      await repo.finish(failed.id, 'FAILED');
      const again = await started(repo, send(), failed.id);
      await repo.finish(again.id, 'SENT');
      const other = await started(repo, send({ personnelId: 'TNM002' }));
      const november = await started(repo, send({ month: '2026-11' }));

      expect(await repo.latest('2026-12')).toEqual(
        new Map([
          ['TNM001', { ...again, result: 'SENT' }],
          ['TNM002', other],
        ]),
      );
      expect(await repo.latest('2026-11')).toEqual(new Map([['TNM001', november]]));
    });

    test('đang có lượt SENDING cùng người cùng tháng thì từ chối; người khác, tháng khác thì không vướng', async () => {
      const { lateReminderSends: repo } = await make();
      const first = await started(repo, send());

      expect(await repo.start(send(), null)).toEqual({ refused: 'sending' });
      expect(await repo.start(send(), first.id)).toEqual({ refused: 'sending' });

      expect(await repo.start(send({ personnelId: 'TNM002' }), null)).toHaveProperty('started');
      expect(await repo.start(send({ month: '2026-11' }), null)).toHaveProperty('started');
      expect(await repo.latest('2026-12')).toHaveProperty('size', 2);
    });

    test('đã có lượt mới hơn lượt người bấm nhìn thấy thì từ chối; thấy đúng lượt mới nhất thì gửi lại được', async () => {
      const { lateReminderSends: repo } = await make();
      const first = await started(repo, send());
      await repo.finish(first.id, 'SENT');

      expect(await repo.start(send(), null)).toEqual({ refused: 'newer' });
      expect(await repo.start(send(), 'không-phải-id')).toEqual({ refused: 'newer' });
      const second = await started(repo, send(), first.id);
      await repo.finish(second.id, 'SENT');
      expect(await repo.start(send(), first.id)).toEqual({ refused: 'newer' });
      expect((await repo.latest('2026-12')).get('TNM001')!.id).toBe(second.id);
    });

    test('20 lượt cùng lúc cho một người: đúng một lượt được ghi', async () => {
      const { lateReminderSends: repo } = await make();
      // Mở sẵn các kết nối của pool, không thì trên Postgres thật lượt đầu xong trước khi các lượt khác kịp kết nối.
      await Promise.all(Array.from({ length: 20 }, () => repo.latest('2026-12')));
      const results = await Promise.all(Array.from({ length: 20 }, () => repo.start(send(), null)));
      expect(results.filter((r) => 'started' in r)).toHaveLength(1);
      expect(results.filter((r) => 'refused' in r && r.refused === 'sending')).toHaveLength(19);
    });

    test('lượt bị ngắt giữa chừng: sau 2 phút thành UNKNOWN và không chặn lượt mới', async () => {
      const { lateReminderSends: repo, clock } = await make();
      const first = await started(repo, send());

      clock.advance(seconds(119));
      expect((await repo.latest('2026-12')).get('TNM001')!.result).toBe('SENDING');
      expect(await repo.start(send(), first.id)).toEqual({ refused: 'sending' });

      clock.advance(seconds(1));
      // Người bấm chưa thấy lượt bị ngắt thì vẫn phải xem lại trước.
      expect(await repo.start(send(), null)).toEqual({ refused: 'newer' });
      expect((await repo.latest('2026-12')).get('TNM001')).toEqual({ ...first, result: 'UNKNOWN' });
      expect(await repo.start(send(), first.id)).toHaveProperty('started');
    });

    test('kết quả về muộn vẫn thay UNKNOWN, không đụng lượt khác', async () => {
      const { lateReminderSends: repo, clock } = await make();
      const slow = await started(repo, send());
      const other = await started(repo, send({ personnelId: 'TNM002' }));
      clock.advance(seconds(120));
      await repo.latest('2026-12');
      await repo.finish(slow.id, 'SENT');
      const latest = await repo.latest('2026-12');
      expect([latest.get('TNM001')!.result, latest.get('TNM002')!.result]).toEqual(['SENT', 'UNKNOWN']);
      expect(latest.get('TNM002')!.id).toBe(other.id);
    });
  });

  group('exports', `${label}: export store`, () => {
    const name = 'BangCong_2026-12_20261201-103000.xlsx';

    test('save trả url và lưu đúng nội dung', async () => {
      const h = await make();
      const content = new Uint8Array([1, 2, 3]);
      const { url } = await h.exportStore.save(name, content);
      content[0] = 9;
      expect(url).toContain(name);
      expect([...h.readExport(name)!]).toEqual([1, 2, 3]);
    });

    test('save trùng tên thì reject ExportNameConflictError và giữ file cũ', async () => {
      const h = await make();
      await h.exportStore.save(name, new Uint8Array([1]));
      const err = await h.exportStore.save(name, new Uint8Array([2])).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ExportNameConflictError);
      expect((err as ExportNameConflictError).fileName).toBe(name);
      expect([...h.readExport(name)!]).toEqual([1]);
    });
  });
}
