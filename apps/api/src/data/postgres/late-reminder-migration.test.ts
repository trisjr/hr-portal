// Migration thêm bảng lượt gửi Mail nhắc đi muộn (issue #337): DB đang chạy bản trước nâng lên thì mọi dữ liệu cũ còn nguyên.
import { afterEach, beforeEach, expect, test } from 'vitest';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { migrateTo, openMemoryDatabase } from '../testing/pglite-database.js';
import type { Database } from './db.js';
import { PgLateReminderSendRepo } from './late-reminder-send-repo.js';
import { migrate } from './migrations.js';

/** Phiên bản ngay trước migration thêm bảng `late_reminder_sends`. */
const PREVIOUS = 35;

let db: Database;

beforeEach(async () => {
  db = await openMemoryDatabase();
  await migrateTo(db, PREVIOUS);
  await db.exec(`
    INSERT INTO units (name, active) VALUES ('Ocean', true);
    INSERT INTO employees (personnel_id, full_name, email, role, attendance_required, logwork_required, active, start_date, unit_id)
      VALUES ('TNM001', 'Nguyễn Văn A', 'a@example.com', 'Member', true, true, true, '2025-01-01', 1),
             ('TNM010', 'Phạm Head', 'head@example.com', 'Head', true, true, true, '2025-01-01', 1);
    INSERT INTO leaves (personnel_id, date, type, half) VALUES ('TNM001', '2026-12-10', 'P', 'MORNING');
    INSERT INTO holidays (date, name) VALUES ('2027-01-01', 'Tết Dương lịch');
    INSERT INTO swap_workdays (date, name) VALUES ('2026-12-19', 'Làm bù');
    INSERT INTO attendance_records (record_id, work_date, personnel_id, full_name, unit_id, in_morning, late_minutes, early_minutes,
        shortfall_minutes, is_compensated, source_audit, flags)
      VALUES ('ATT-20261208-TNM001', '2026-12-08', 'TNM001', 'Nguyễn Văn A', 1, '2026-12-08T01:22:00Z', 22, 0, 22, false, '["SELF"]', '[]');
    INSERT INTO requests (request_id, type, personnel_id, work_date, shift, reason, status, created_at)
      VALUES ('REQ-20261208-TNM001-LATE_GRACE-MORNING', 'LATE_GRACE', 'TNM001', '2026-12-08', 'MORNING', 'Kẹt xe', 'ACCEPTED', '2026-12-08T01:22:00Z');
    INSERT INTO notifications (key, recipient, kind, work_date, card, status, next_attempt_at, created_at, updated_at)
      VALUES ('CARD-1', 'a@example.com', 'CHECK_IN', '2026-12-08', '{"text":"Chào"}', 'QUEUED', '2026-12-08T01:00:00Z', '2026-12-08T01:00:00Z', '2026-12-08T01:00:00Z');
    INSERT INTO logwork_entries (personnel_id, work_date, added_at, project, content) VALUES ('TNM001', '2026-12-08', '2026-12-08T10:00:00Z', 'Dev', 'Viết API');
    INSERT INTO timesheet_hashes (key, hash) VALUES ('ATT-20261208-TNM001', 'h1');
  `);
});

afterEach(() => db.close());

/** Mọi dòng của mọi bảng, trừ `schema_version`. */
async function everything(): Promise<Record<string, unknown[]>> {
  const { rows } = await db.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> 'schema_version' ORDER BY 1",
  );
  const tables: Record<string, unknown[]> = {};
  for (const { name } of rows) tables[name] = (await db.query(`SELECT * FROM ${name}`)).rows;
  return tables;
}

test('nâng từ bản trước: mọi bảng cũ còn nguyên từng giá trị, chỉ thêm một bảng trống', async () => {
  const before = await everything();
  expect(before.employees).toHaveLength(2);
  expect(before.attendance_records).toHaveLength(1);

  await migrate(db);

  expect(await everything()).toEqual({ ...before, late_reminder_sends: [] });
});

test('sau khi nâng: lưu đủ nội dung mail, người nhận, CC và người bấm; service khởi động lại vẫn còn', async () => {
  await migrate(db);
  const repo = new PgLateReminderSendRepo(db, new FakeClock(new Date('2026-12-31T03:00:00Z')));
  const message = {
    to: 'a@example.com',
    cc: ['head@example.com'],
    subject: 'TỔNG HỢP THỜI GIAN CHECK-IN MUỘN THÁNG 12/2026',
    html: `<p>Thân gửi Nguyễn Văn A, "22 phút" & 'đã duyệt' \\ $1</p>\n`,
  };
  const r = await repo.start({ personnelId: 'TNM001', month: '2026-12', message, sentBy: 'TNM020' }, null);
  if (!('started' in r)) throw new Error('phải ghi được');
  await repo.finish(r.started.id, 'SENT');

  await migrate(db);

  expect((await db.query('SELECT * FROM late_reminder_sends')).rows).toEqual([
    {
      id: 1,
      personnel_id: 'TNM001',
      month: '2026-12',
      recipient: 'a@example.com',
      cc: ['head@example.com'],
      subject: message.subject,
      html: message.html,
      sent_by: 'TNM020',
      started_at: new Date('2026-12-31T03:00:00Z'),
      result: 'SENT',
    },
  ]);
});
