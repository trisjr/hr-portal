import { describe, expectTypeOf, it } from 'vitest';
import { ACTION_VERBS } from './index.js';
import type {
  ActionRequestDto,
  ActionResultDto,
  ActionVerb,
  ApiError,
  ApprovalListItemDto,
  ApprovalStateDto,
  CheckInStateDto,
  CheckInViewDto,
  CheckOutStateDto,
  CheckOutViewDto,
  ApprovalViewDto,
  LeaveType,
  LogworkEditorDto,
  MeDto,
  ReportDto,
  TodayDto,
  ViewDto,
} from './index.js';

const ISO = '2026-11-30T01:00:00.000Z';
const DAY = '2026-11-30';

describe('contract DTO types', () => {
  it('MeDto', () => {
    const owner: MeDto = {
      upn: 'a@b.c',
      isOwner: true,
      can: { adminRights: false, manageHrData: true, seeReports: true, seeAttendanceDetail: false, seeMyMonth: false },
      employee: null,
    };
    const member: MeDto = {
      upn: 'a@b.c',
      isOwner: false,
      can: { adminRights: false, manageHrData: false, seeReports: false, seeAttendanceDetail: true, seeMyMonth: true },
      employee: { personnelId: 'E1', fullName: 'A', role: 'Head', unit: null },
    };
    expectTypeOf(owner.employee).toEqualTypeOf<MeDto['employee']>();
    expectTypeOf(member).toEqualTypeOf<MeDto>();
    expectTypeOf<NonNullable<MeDto['employee']>['role']>().toEqualTypeOf<'Member' | 'Head' | 'Admin' | 'CEO'>();
    expectTypeOf<NonNullable<MeDto['employee']>['unit']>().toEqualTypeOf<string | null>();
    expectTypeOf<MeDto['can']>().toEqualTypeOf<{
      adminRights: boolean;
      manageHrData: boolean;
      seeReports: boolean;
      seeAttendanceDetail: boolean;
      seeMyMonth: boolean;
    }>();
  });

  it('ViewDto kinds', () => {
    expectTypeOf<ViewDto['kind']>().toEqualTypeOf<
      'checkIn' | 'checkOut' | 'approval' | 'exportReady' | 'notice'
    >();
  });

  it('trạng thái màn hình: Time mặc định là chuỗi ISO, API dùng Date', () => {
    expectTypeOf<CheckInViewDto['state']>().toEqualTypeOf<CheckInStateDto>();
    expectTypeOf<CheckOutViewDto['state']>().toEqualTypeOf<CheckOutStateDto>();
    expectTypeOf<ApprovalViewDto['state']>().toEqualTypeOf<ApprovalStateDto>();

    expectTypeOf<Extract<CheckInStateDto, { kind: 'notOpen' }>['opensAt']>().toEqualTypeOf<string>();
    expectTypeOf<Extract<CheckInStateDto, { kind: 'expired' }>['inAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Extract<CheckInStateDto, { kind: 'expired' }>['outAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Extract<CheckInStateDto, { kind: 'done' }>['inAt']>().toEqualTypeOf<string>();
    expectTypeOf<Extract<CheckInStateDto, { kind: 'done' }>['outAt']>().toEqualTypeOf<string | null>();
    expectTypeOf<Extract<CheckInStateDto<Date>, { kind: 'notOpen' }>['opensAt']>().toEqualTypeOf<Date>();
    expectTypeOf<Extract<CheckInStateDto<Date>, { kind: 'expired' }>['inAt']>().toEqualTypeOf<Date | null>();
    expectTypeOf<Extract<CheckInStateDto<Date>, { kind: 'done' }>['inAt']>().toEqualTypeOf<Date>();
    expectTypeOf<Extract<CheckInStateDto<Date>, { kind: 'done' }>['outAt']>().toEqualTypeOf<Date | null>();

    expectTypeOf<Extract<CheckOutStateDto<Date>, { kind: 'early' }>['endsAt']>().toEqualTypeOf<Date>();
    expectTypeOf<Extract<CheckOutStateDto<Date>, { kind: 'done' }>['outAt']>().toEqualTypeOf<Date>();

    expectTypeOf<Extract<ApprovalStateDto<Date>, { kind: 'decided' }>['decidedAt']>().toEqualTypeOf<Date>();
    expectTypeOf<Extract<ApprovalStateDto<Date>, { kind: 'pending' }>['heldBy']>().toEqualTypeOf<{ name: string; at: Date } | null>();
  });

  it('ViewDto checkOut: logwork editor', () => {
    const base = { personnelId: 'E1', workDate: DAY, shift: 'AFTERNOON' } as const;
    const logworkEditor: LogworkEditorDto = {
      required: true,
      projects: [{ name: 'HR Portal', description: null }],
      entries: [{ lineId: '1', addedAt: ISO, project: 'HR Portal', content: 'x', links: ['https://example.com'], detail: null }],
    };
    const views: ViewDto[] = [
      { kind: 'checkOut', view: { ...base, logworkEditor: null, state: { kind: 'open' } } },
      { kind: 'checkOut', view: { ...base, logworkEditor, state: { kind: 'done', outAt: ISO, note: null } } },
    ];
    expectTypeOf(views).toEqualTypeOf<ViewDto[]>();
  });

  it('ViewDto approval: request and punches', () => {
    const request = {
      requestId: 'REQ-1',
      type: 'LATE_GRACE',
      personnelId: 'E1',
      workDate: DAY,
      shift: 'MORNING',
      reason: 'r',
      note: null,
      status: 'OPEN',
      approver: 'E2',
      decidedBy: null,
      decidedAt: null,
      submitDeadline: null,
      createdAt: ISO,
      version: 0,
      absence: null,
    } as const;
    const requester = { personnelId: 'E1', fullName: 'A', unit: null } as const;
    const punches = { inMorning: ISO, outMorning: null, inAfternoon: null, outAfternoon: null } as const;
    const views: ViewDto[] = [
      { kind: 'approval', view: { request, requester, punches, state: { kind: 'forbidden' } } },
    ];
    expectTypeOf(views).toEqualTypeOf<ViewDto[]>();
  });

  it('ViewDto exportReady and notice', () => {
    const views: ViewDto[] = [
      { kind: 'exportReady', month: '2026-11', url: 'https://x' },
      { kind: 'notice', title: 't', lines: ['a', 'b'] },
    ];
    expectTypeOf(views).toEqualTypeOf<ViewDto[]>();
  });

  it('dates are strings, not Date', () => {
    // @ts-expect-error Date không phải JSON: phải là chuỗi ISO 8601
    const bad: ViewDto = { kind: 'checkOut', view: { personnelId: 'E1', workDate: DAY, shift: 'MORNING', logworkEditor: null, state: { kind: 'done', outAt: new Date(), note: null } } };
    expectTypeOf(bad).not.toBeAny();
    // @ts-expect-error kind lạ bị từ chối
    const unknown: ViewDto = { kind: 'other' };
    expectTypeOf(unknown).not.toBeAny();
  });

  it('ActionResultDto', () => {
    const view: ActionResultDto = { kind: 'view', view: { kind: 'notice', title: 't', lines: [] } };
    const message: ActionResultDto = { kind: 'message', text: 'hi' };
    expectTypeOf<ActionResultDto['kind']>().toEqualTypeOf<'view' | 'message'>();
    expectTypeOf(view).not.toBeAny();
    expectTypeOf(message).not.toBeAny();
    expectTypeOf<Extract<ActionResultDto, { kind: 'view' }>['view']>().toEqualTypeOf<ViewDto>();
    expectTypeOf<Extract<ActionResultDto, { kind: 'message' }>['text']>().toEqualTypeOf<string>();
  });

  it('TodayDto', () => {
    const today: TodayDto = {
      punches: [
        { view: { kind: 'notice', title: 't', lines: [] } },
        { view: { kind: 'checkIn', view: { personnelId: 'E1', workDate: DAY, shift: 'MORNING', state: { kind: 'notOpen', opensAt: ISO } } } },
      ],
      pending: [{ requestId: 'R1', requesterName: 'A', type: 'LATE_GRACE', date: DAY, shift: 'MORNING' }],
      dayOff: { kind: 'holiday', name: 'Tết' },
      shiftsOnLeave: [{ shift: 'MORNING', type: 'Ô' }],
      timeOff: {
        from: DAY,
        to: DAY,
        ahead: [{ from: DAY, to: DAY, reason: { kind: 'leave', types: ['P', 'KL'] } }],
        next: { startsAt: ISO, checkInOpensAt: ISO, shifts: ['MORNING'] },
      },
      holidays: [{ date: DAY, name: 'Tết' }],
      sources: { hasProxyPunch: false },
      issues: { count: 2, closesAt: ISO },
      shifts: { morning: { start: '08:00', end: '12:00' }, afternoon: { start: '13:30', end: '17:30' } },
      now: ISO,
      nextChangeAt: null,
    };
    expectTypeOf(today.punches).toEqualTypeOf<{ view: ViewDto }[]>();
    expectTypeOf(today.pending).toEqualTypeOf<ApprovalListItemDto[]>();
    expectTypeOf(today.sources).toEqualTypeOf<{ hasProxyPunch: boolean }>();
    expectTypeOf(today.shifts.morning).toEqualTypeOf<{ start: string; end: string }>();
    expectTypeOf(today.now).toEqualTypeOf<string>();
    expectTypeOf(today.nextChangeAt).toEqualTypeOf<string | null>();
    expectTypeOf<LeaveType>().toEqualTypeOf<'P' | 'Ô' | 'KL'>();
    expectTypeOf(today.dayOff).toEqualTypeOf<
      { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; type: LeaveType } | null
    >();
    expectTypeOf(today.shiftsOnLeave).toEqualTypeOf<{ shift: 'MORNING' | 'AFTERNOON'; type: LeaveType }[]>();
    expectTypeOf(today.timeOff!.next).toEqualTypeOf<{ startsAt: string; checkInOpensAt: string; shifts: ('MORNING' | 'AFTERNOON')[] }>();
    expectTypeOf(today.timeOff!.ahead[0]!.reason).toEqualTypeOf<
      { kind: 'holiday'; name: string } | { kind: 'weekend' } | { kind: 'leave'; types: LeaveType[] }
    >();
    expectTypeOf(today.holidays).toEqualTypeOf<{ date: string; name: string }[]>();
  });

  it('ActionVerb khớp phần tử của ACTION_VERBS', () => {
    expectTypeOf<ActionVerb>().toEqualTypeOf<(typeof ACTION_VERBS)[number]>();
    expectTypeOf<ActionVerb>().toEqualTypeOf<
      | 'punch'
      | 'lateReason'
      | 'addLogwork'
      | 'editLogwork'
      | 'deleteLogwork'
      | 'confirmDraft'
      | 'confirmDrafts'
      | 'editDraft'
      | 'discardDraft'
      | 'decide'
      | 'decideAbsence'
      | 'reopen'
      | 'proxy'
      | 'removePunch'
    >();
  });

  it('ActionRequestDto: mọi giá trị là chuỗi, field có tập giá trị đóng là literal union', () => {
    const requests: ActionRequestDto[] = [
      { verb: 'punch', personnelId: 'E1', workDate: DAY, card: 'CHECK_OUT', shift: 'AFTERNOON', choice: 'confirm', note: 'về sớm' },
      { verb: 'lateReason', personnelId: 'E1', workDate: DAY, shift: 'MORNING' },
      { verb: 'addLogwork', personnelId: 'E1', workDate: DAY, project: 'HR Portal', links: 'https://a.b\nhttps://c.d' },
      { verb: 'decide', requestId: 'R1', decision: 'approve', from: 'report', version: '3' },
      { verb: 'decideAbsence', requestId: 'R1', decision: 'Ro', version: '0' },
      { verb: 'proxy', mode: 'all', personnelId: '', slot: 'outAfternoon', workDate: DAY, time: '17:30' },
      { verb: 'removePunch', personnelId: 'E1', slot: 'inAfternoon', workDate: DAY, reason: 'chấm nhầm slot' },
    ];
    expectTypeOf(requests).not.toBeAny();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'punch' }>['card']>().toEqualTypeOf<'CHECK_IN' | 'CHECK_OUT'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'punch' }>['choice']>().toEqualTypeOf<'confirm'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'decide' }>['decision']>().toEqualTypeOf<'approve' | 'pending' | 'reject'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'decide' }>['from']>().toEqualTypeOf<'approval' | 'report'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'decideAbsence' }>['decision']>().toEqualTypeOf<'P' | 'KL' | 'Ro' | 'pending'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'decideAbsence' }>['fullDay']>().toEqualTypeOf<'true' | 'false' | undefined>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'decideAbsence' }>['ruleBreach']>().toEqualTypeOf<'true' | 'false' | undefined>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'proxy' }>['mode']>().toEqualTypeOf<'one' | 'all'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'proxy' }>['slot']>().toEqualTypeOf<'inMorning' | 'outMorning' | 'inAfternoon' | 'outAfternoon'>();
    expectTypeOf<Extract<ActionRequestDto, { verb: 'lateReason' }>['shift']>().toEqualTypeOf<'MORNING' | 'AFTERNOON'>();
  });

  it('ReportDto and ApiError', () => {
    const report: ReportDto = {
      title: 'T',
      sections: [
        { kind: 'metrics', heading: 'h', items: [{ label: 'l', value: 'v' }] },
        { kind: 'list', heading: 'h', emptyText: 'e', items: [{ text: 't', approvalRequestId: null }] },
        { kind: 'table', heading: 'h', columns: ['a'], rows: [['1']] },
      ],
    };
    const err: ApiError = { error: 'boom' };
    expectTypeOf<ReportDto['sections'][number]['kind']>().toEqualTypeOf<'metrics' | 'list' | 'table' | 'breakdown' | 'ranking' | 'matrix'>();
    expectTypeOf(report.title).toEqualTypeOf<string>();
    expectTypeOf(err.error).toEqualTypeOf<string>();
  });
});
