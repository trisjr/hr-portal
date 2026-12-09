// D7 (plan P2 mục 5): chốt công tháng với dữ liệu mẫu 1 tháng: file trong `HR_Exports`, Admin nhận link (Q15).
import { describe, expect, test } from 'vitest';
import { vn } from '../bot/testing/fixtures.js';
import { recordIdOf } from '../shared/model/attendance.js';
import { emptyRecord } from '../bot/punches.js';
import { parseLocalDate, type LocalDate } from '../shared/time.js';
import { runClock } from './testing/day.js';
import { createHarness, HARNESS_OWNER_EMAIL, type Harness } from './testing/harness.js';

const d = parseLocalDate;
const OWNER = { kind: 'email', email: HARNESS_OWNER_EMAIL } as const;
/** Mọi Admin và CEO `Active` của fixture rồi owner. */
const TARGETS = [
  { kind: 'person', personnelId: 'TNM020' },
  { kind: 'person', personnelId: 'TNM021' },
  { kind: 'person', personnelId: 'TNM030' },
  OWNER,
] as const;

const files = (h: Harness) => [...h.exportStore.files.keys()];
const exportCards = (h: Harness) =>
  h.recorder.sent.flatMap((s) => (s.intent.kind === 'EXPORT_READY' ? [{ target: s.target, ...s.intent }] : []));
/** Cảnh báo đi tới mọi Admin và owner; đếm theo bản của owner để mỗi cảnh báo chỉ tính một lần. */
const alerts = (h: Harness) =>
  h.recorder.sent.flatMap((s) => (s.intent.kind === 'ADMIN_ALERT' && s.target.kind === 'email' ? [s.intent.message] : []));

/** Vài bản ghi có mốc giờ thật trong tháng, để file có nội dung. */
async function seedMonth(h: Harness, days: LocalDate[]) {
  for (const date of days) {
    for (const e of h.people.filter((p) => p.attendanceRequired)) {
      await h.repos.attendance.mutate(recordIdOf(date, e.personnelId), () => ({
        ...emptyRecord(e, date),
        inMorning: vn(date, '08:05'),
        outMorning: vn(date, '12:00'),
        inAfternoon: vn(date, '13:30'),
        outAfternoon: vn(date, '17:30'),
      }));
    }
  }
}

describe('D7: chốt công tháng', () => {
  test('10:30 ngày 1 xuất file tháng trước, Admin và CEO nhận link, workDate ghim bằng ngày chốt', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:25') });
    await seedMonth(h, [d('2026-12-01'), d('2026-12-15'), d('2026-12-31')]);
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '10:29'));
    expect(files(h)).toEqual([]);

    await runClock(h, vn('2027-01-01', '10:31'));
    expect(files(h)).toEqual(['BangCong_2026-12_20270101-103000.xlsx']);
    expect(h.exportStore.files.get(files(h)[0]!)!.byteLength).toBeGreaterThan(0);
    expect(exportCards(h)).toEqual(
      TARGETS.map((target) => ({
        target,
        kind: 'EXPORT_READY',
        workDate: '2027-01-01',
        month: '12/2026',
        url: 'memory://HR_Exports/BangCong_2026-12_20270101-103000.xlsx',
      })),
    );
  });

  test('ngày 1 rơi vào Thứ 7 (01/05/2027): vẫn chốt 10:30 ngày 1 (ADR 0001)', async () => {
    const h = createHarness({ now: vn('2027-05-01', '10:25') });
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-05-01', '10:31'));
    expect(files(h)).toEqual(['BangCong_2027-04_20270501-103000.xlsx']);
    expect(exportCards(h).map((c) => [c.workDate, c.month])).toEqual(TARGETS.map(() => ['2027-05-01', '04/2027']));
  });

  test('ngày 1 nằm giữa Tết 01/02–09/02/2027: vẫn chốt tháng 1 lúc 10:30 ngày 01/02', async () => {
    const h = createHarness({ now: vn('2027-02-01', '10:25'), goLiveDate: d('2027-01-04') });
    h.repos.holidays.seed(
      ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-05', '2027-02-08', '2027-02-09'].map((date) => ({
        date: d(date),
        name: 'Tết',
      })),
    );
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-02-01', '10:31'));
    expect(files(h)).toEqual(['BangCong_2027-01_20270201-103000.xlsx']);
  });

  test('chạy lại và khởi động lại: không gửi lần 2, không thêm file', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:25') });
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '11:00'));
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '11:30'));
    h.clock.set(vn('2027-01-04', '09:00'));
    h.restart();
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-04', '09:10'));

    expect(files(h)).toHaveLength(1);
    expect(exportCards(h)).toHaveLength(TARGETS.length);
  });

  test('đã xuất file nhưng chết trước khi gửi xong (nhật ký còn Đang gửi): khởi động lại gửi lại đúng link đó, không xuất file mới', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:40') });
    const intent = { kind: 'EXPORT_READY', workDate: d('2027-01-01'), month: '12/2026', url: 'memory://HR_Exports/da-xuat.xlsx' } as const;
    await h.repos.botState.putCard({
      key: `CARD-2027-01-01-EXPORT_READY-12/2026-${HARNESS_OWNER_EMAIL}`,
      workDate: d('2027-01-01'),
      cardKind: 'EXPORT_READY',
      status: 'Đang gửi',
      target: OWNER,
      intent,
      conversationId: null,
      activityId: null,
      error: null,
    });
    await h.jobs.bootstrap();

    expect(files(h)).toEqual([]);
    expect(exportCards(h).map((c) => c.url)).toEqual(TARGETS.map(() => 'memory://HR_Exports/da-xuat.xlsx'));
  });

  test('mới có một người nhận Đã gửi (các người nhận khác chưa): chạy lại gửi tiếp link đó cho người còn lại, không xuất file mới', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:40') });
    const intent = { kind: 'EXPORT_READY', workDate: d('2027-01-01'), month: '12/2026', url: 'memory://HR_Exports/da-xuat.xlsx' } as const;
    await h.repos.botState.putCard({
      key: `CARD-2027-01-01-EXPORT_READY-12/2026-TNM020`,
      workDate: d('2027-01-01'),
      cardKind: 'EXPORT_READY',
      status: 'Đã gửi',
      target: TARGETS[0],
      intent,
      conversationId: null,
      activityId: null,
      error: null,
    });
    await h.jobs.bootstrap();

    expect(files(h)).toEqual([]);
    expect(exportCards(h).map((c) => [c.target, c.url])).toEqual([
      [TARGETS[1], intent.url],
      [TARGETS[2], intent.url],
      [TARGETS[3], intent.url],
    ]);
  });

  test('mọi người nhận đã Đã gửi: không xuất file, không gửi lại', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:40') });
    const intent = { kind: 'EXPORT_READY', workDate: d('2027-01-01'), month: '12/2026', url: 'memory://HR_Exports/da-xuat.xlsx' } as const;
    for (const target of TARGETS) {
      await h.repos.botState.putCard({
        key: `CARD-2027-01-01-EXPORT_READY-12/2026-${target.kind === 'person' ? target.personnelId : target.email}`,
        workDate: d('2027-01-01'),
        cardKind: 'EXPORT_READY',
        status: 'Đã gửi',
        target,
        intent,
        conversationId: null,
        activityId: null,
        error: null,
      });
    }
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '11:00'));

    expect(files(h)).toEqual([]);
    expect(exportCards(h)).toEqual([]);
  });

  test('trùng tên file (ExportNameConflictError): báo Admin, không thử lại ngay, không gửi link', async () => {
    const h = createHarness({ now: vn('2027-01-01', '10:25') });
    h.exportStore.files.set('BangCong_2026-12_20270101-103000.xlsx', new Uint8Array([1]));
    await h.jobs.bootstrap();
    await runClock(h, vn('2027-01-01', '11:30'));

    expect(exportCards(h)).toEqual([]);
    const conflict = alerts(h).filter((m) => m.includes('Month-end export for 12/2026'));
    expect(conflict).toHaveLength(1);
    expect(conflict[0]).toContain('BangCong_2026-12_20270101-103000.xlsx');
    expect(h.logger.lines.filter((l) => l.includes('Chốt công tháng trùng tên file'))).toHaveLength(1);
  });

  test('tháng nằm trọn trước GoLiveDate không chốt (chốt 01/12/2026 với GoLiveDate 07/12/2026)', async () => {
    const h = createHarness({ now: vn('2026-12-01', '10:25'), goLiveDate: d('2026-12-07') });
    await h.jobs.bootstrap();
    await runClock(h, vn('2026-12-01', '11:00'));
    expect(files(h)).toEqual([]);
    expect(exportCards(h)).toEqual([]);
  });
});
