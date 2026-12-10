// Migration mã tiếng Anh (ADR 0014, issue #219): DB dữ liệu cũ (giá trị enum là nhãn tiếng Việt) migrate sang mã.
// Các ticket con thêm SQL vào migration `ENGLISH_CODES_VERSION` và thêm assert vào file này; seed đã phủ mọi bảng.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openMemoryDatabase } from '../testing/pglite-database.js';
import { NotificationSender } from '../../notify/notification-sender.js';
import { requestIdOf } from '../../shared/model/request.js';
import { cardKey, type CardIntent } from '../../shared/ports/card-sender.js';
import { parseLocalDate } from '../../shared/time.js';
import { PgBotStateRepo } from './bot-state-repo.js';
import type { Database } from './db.js';
import { MIGRATIONS, migrate } from './migrations.js';
import { PgNotificationRepo } from './notification-repo.js';
import { PgEmployeeRepo } from './reference-repos.js';
import { FakeClock } from '../../shared/fakes/fake-clock.js';
import { createDispatcher } from '../../notify/dispatcher.js';
import type { FlowClient } from '../../notify/flow-client.js';
import { shouldSend } from '../../jobs/send.js';

/** Migration đổi giá trị lưu trữ sang mã tiếng Anh. */
const ENGLISH_CODES_VERSION = 21;

const OPEN_ABSENT = 'REQ-20261207-TNM008-ABSENT_SHIFT-Chiều';
const OPEN_ABSENT_CARD = `CARD-2026-12-07-ABSENT_SHIFT-${OPEN_ABSENT}-ADMIN_CHAT`;
const DECIDED_ABSENT = 'REQ-20261207-TNM008-ABSENT_SHIFT-Sáng';
const PENDING_GRACE = 'REQ-20261207-TNM009-LATE_GRACE-Sáng';
const CANCELLED_ABSENT = 'REQ-20261204-TNM009-ABSENT_SHIFT-Sáng';
const HAS_LOGWORK = 'REQ-20261204-TNM008-NO_LOGWORK';
const REJECTED_PUNCH = 'REQ-20261203-TNM009-MISSING_PUNCH-Chiều';
const EXPIRED_GRACE = 'REQ-20261202-TNM010-LATE_GRACE-Sáng';

/** Mã HR giữ nguyên dù có dấu (ADR 0014). */
const HR_CODES = new Set(['Ô']);

/** Chạy các migration tới hết `version`, như DB production trước khi deploy bản mới. */
async function migrateTo(db: Database, version: number): Promise<void> {
  await db.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
  for (let v = 1; v <= version; v++) {
    await db.exec(MIGRATIONS[v - 1]!);
    await db.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, now())', [v]);
  }
}

/** Dữ liệu dạng cũ ở mọi bảng #219 đổi, có tham chiếu chéo đơn ↔ log ↔ thẻ (`bot_state`, `notifications`). */
async function seedOldFormat(db: Database): Promise<void> {
  const requests: [string, string, string, string, string | null, string, string | null][] = [
    // [request_id, type, personnel_id, work_date, shift, status, absence]
    [OPEN_ABSENT, 'ABSENT_SHIFT', 'TNM008', '2026-12-07', 'Chiều', 'Chờ duyệt', null],
    [DECIDED_ABSENT, 'ABSENT_SHIFT', 'TNM008', '2026-12-07', 'Sáng', 'Đã duyệt', '{"code":"P","fullDay":false,"ruleBreach":false}'],
    [PENDING_GRACE, 'LATE_GRACE', 'TNM009', '2026-12-07', 'Sáng', 'Tạm hoãn', null],
    [CANCELLED_ABSENT, 'ABSENT_SHIFT', 'TNM009', '2026-12-04', 'Sáng', 'Đã hủy', null],
    [HAS_LOGWORK, 'NO_LOGWORK', 'TNM008', '2026-12-04', null, 'Đã có logwork', null],
    [REJECTED_PUNCH, 'MISSING_PUNCH', 'TNM009', '2026-12-03', 'Chiều', 'Từ chối', null],
    [EXPIRED_GRACE, 'LATE_GRACE', 'TNM010', '2026-12-02', 'Sáng', 'Quá hạn', null],
  ];
  for (const [id, type, person, date, shift, status, absence] of requests) {
    await db.query(
      `INSERT INTO requests (request_id, type, personnel_id, work_date, shift, reason, status, created_at, absence)
       VALUES ($1, $2, $3, $4, $5, 'Lý do', $6, '2026-12-07T01:00:00Z', $7)`,
      [id, type, person, date, shift, status, absence],
    );
  }

  const logs: [string, string, string, string | null, string | null][] = [
    // [source, record_id, field, old_value, new_value]
    ['Admin xử lý', DECIDED_ABSENT, 'Status', 'Chờ duyệt', 'Đã duyệt'],
    ['Admin xử lý', OPEN_ABSENT, 'Status', 'Chờ duyệt', 'Đã duyệt'],
    ['Mở lại', OPEN_ABSENT, 'Status', 'Đã duyệt', 'Chờ duyệt'],
    ['Admin xử lý', PENDING_GRACE, 'Status', 'Chờ duyệt', 'Tạm hoãn'],
    ['Hủy ca vắng', CANCELLED_ABSENT, 'Status', 'Đã duyệt (P, Cả ngày, Vi phạm nội quy)', 'Đã hủy'],
    ['Có logwork', HAS_LOGWORK, 'Status', 'Chờ duyệt', 'Đã có logwork'],
    ['Admin xử lý', REJECTED_PUNCH, 'Status', 'Chờ duyệt', 'Từ chối'],
    ['ADMIN_PROXY', 'ATT-20261207-TNM009', 'InMorning', null, '2026-12-07T01:05:00.000Z'],
  ];
  for (const [source, recordId, field, oldValue, newValue] of logs) {
    await db.query(
      `INSERT INTO adjustment_logs (at, actor, subject, source, record_id, field, old_value, new_value, reason)
       VALUES ('2026-12-07T02:00:00Z', 'TNM001', 'TNM008', $1, $2, $3, $4, $5, NULL)`,
      [source, recordId, field, oldValue, newValue],
    );
  }

  const records: [string, string, string | null, string | null, string | null, string][] = [
    // [record_id, work_date, shift1_status, shift2_status, logwork_status, source_audit]
    ['ATT-20261207-TNM008', '2026-12-07', 'Nghỉ phép (P)', 'Vắng (Ro)', 'Không', '["Tự bấm Teams"]'],
    ['ATT-20261207-TNM009', '2026-12-07', 'Muộn', 'Đúng giờ', 'Có', '["Tự bấm Teams","ADMIN_PROXY"]'],
    ['ATT-20261204-TNM008', '2026-12-04', 'Nghỉ ốm (Ô)', 'Nghỉ không lương (KL)', 'Đã giải trình', '[]'],
    ['ATT-20261203-TNM008', '2026-12-03', 'Nghỉ lễ (L)', 'Nghỉ lễ (L)', 'Không áp dụng', '[]'],
    ['ATT-20261202-TNM008', '2026-12-02', 'Đúng giờ', null, 'Lỗi đọc', '["Tự bấm Teams"]'],
  ];
  for (const [id, date, shift1, shift2, logwork, audit] of records) {
    await db.query(
      `INSERT INTO attendance_records (record_id, work_date, personnel_id, full_name, shift1_status, shift2_status,
         late_minutes, early_minutes, shortfall_minutes, is_compensated, logwork_status, source_audit, flags)
       VALUES ($1, $2, $3, 'Nguyễn Văn A', $4, $5, 0, 0, 0, false, $6, $7, '[]')`,
      [id, date, id.slice(-6), shift1, shift2, logwork, audit],
    );
  }

  const leaves: [string, string, string, string][] = [
    ['TNM008', '2026-12-07', 'P', 'Sáng'],
    ['TNM010', '2026-12-08', 'KL', 'Cả ngày'],
    ['TNM011', '2026-12-09', 'Ô', 'Chiều'],
  ];
  for (const [person, date, type, half] of leaves) {
    await db.query('INSERT INTO leaves (personnel_id, date, type, half) VALUES ($1, $2, $3, $4)', [person, date, type, half]);
  }

  // Thẻ đã dựng (`notifications.card`): nút mở `/duyet/<mã đơn đã encodeURIComponent>`, như `linkFor`.
  const textCard = (...texts: string[]) => ({ type: 'AdaptiveCard', body: texts.map((text) => ({ type: 'TextBlock', text })) });
  const linkCard = (requestId: string) => ({
    ...textCard('Ca chiều vắng'),
    actions: [{ type: 'Action.OpenUrl', title: 'Xem đơn', url: `https://hr.example.com/duyet/${encodeURIComponent(requestId)}` }],
  });
  const cards: {
    key: string;
    kind: string;
    cardStatus: string;
    notificationStatus: string;
    target: unknown;
    intent: object;
    card?: object;
  }[] = [
    {
      key: OPEN_ABSENT_CARD,
      kind: 'ABSENT_SHIFT',
      cardStatus: 'Đã gửi',
      notificationStatus: 'Đã gửi',
      target: { kind: 'adminChat' },
      intent: { requestId: OPEN_ABSENT, personnelId: 'TNM008', name: 'Nguyễn Văn A', shift: 'Chiều', outcome: null },
      card: linkCard(OPEN_ABSENT),
    },
    {
      key: `CARD-2026-12-07-APPROVAL-${PENDING_GRACE}-ADMIN_CHAT`,
      kind: 'APPROVAL',
      cardStatus: 'Đã gửi',
      notificationStatus: 'Chờ gửi',
      target: { kind: 'adminChat' },
      intent: { requestId: PENDING_GRACE, outcome: { status: 'Pending', by: 'Ngọc', at: '2026-12-07T02:00:00.000Z' } },
      card: linkCard(PENDING_GRACE),
    },
    {
      key: 'CARD-2026-12-07-CHECK_IN-Sáng-TNM008',
      kind: 'CHECK_IN',
      cardStatus: 'Đang gửi',
      notificationStatus: 'Chờ gửi',
      target: { kind: 'person', personnelId: 'TNM008' },
      intent: { shift: 'Sáng' },
    },
    {
      key: 'CARD-2026-12-07-ABSENT_DIGEST-Chiều-TNM002',
      kind: 'ABSENT_DIGEST',
      cardStatus: 'Lỗi',
      notificationStatus: 'Lỗi',
      target: { kind: 'person', personnelId: 'TNM002' },
      intent: { shift: 'Chiều', unit: 'Dev', names: ['Nguyễn Văn A'] },
    },
    {
      key: 'CARD-2026-12-07-REPORT-Ngày-Admin-TNM001',
      kind: 'REPORT',
      cardStatus: 'Đã gửi',
      notificationStatus: 'Đã gửi',
      target: { kind: 'person', personnelId: 'TNM001' },
      intent: { period: 'Ngày', audience: { role: 'Admin' } },
    },
    {
      key: 'CARD-2026-12-07-REPORT-Tuần-Head-3-TNM002',
      kind: 'REPORT',
      cardStatus: 'Đã gửi',
      notificationStatus: 'Đã gửi',
      target: { kind: 'person', personnelId: 'TNM002' },
      intent: { period: 'Tuần', audience: { role: 'Head', unit: { id: 3, name: 'Dev', active: true } } },
    },
    {
      key: `CARD-2026-12-07-ADMIN_ALERT-CARD-UPDATE-${PENDING_GRACE}-1765072800000-TNM001`,
      kind: 'ADMIN_ALERT',
      cardStatus: 'Đã gửi',
      notificationStatus: 'Đã gửi',
      target: { kind: 'person', personnelId: 'TNM001' },
      intent: { alertId: `CARD-UPDATE-${PENDING_GRACE}-1765072800000`, message: `Request ${PENDING_GRACE} is pending` },
      card: textCard('Cảnh báo', `Request ${PENDING_GRACE} is pending`),
    },
  ];
  for (const c of cards) {
    const intent = { kind: c.kind, workDate: '2026-12-07', ...c.intent };
    const group = (c.target as { kind: string }).kind === 'adminChat';
    await db.query(
      `INSERT INTO bot_state (key, work_date, card_kind, status, target, intent, updated_at)
       VALUES ($1, '2026-12-07', $2, $3, $4, $5, '2026-12-07T02:00:00Z')`,
      [c.key, c.kind, c.cardStatus, JSON.stringify(c.target), JSON.stringify(intent)],
    );
    await db.query(
      `INSERT INTO notifications (key, recipient, target, kind, work_date, card, status, message_id, next_attempt_at,
         created_at, updated_at)
       VALUES ($1, $2, $3, $4, '2026-12-07', $5, $6, $7, '2026-12-07T02:00:00Z', '2026-12-07T02:00:00Z',
         '2026-12-07T02:00:00Z')`,
      [
        c.key,
        group ? '19:admin@thread.v2' : 'a@tenomad.com',
        group ? 'group' : 'user',
        c.kind,
        JSON.stringify(c.card ?? textCard('Ca chiều vắng')),
        c.notificationStatus,
        group ? 'M1' : null,
      ],
    );
  }
}

/**
 * Giá trị có chữ tiếng Việt (ký tự ngoài ASCII, trừ mã HR) của biểu thức `expr` trên `table`, vd. `status`,
 * `key`, `intent->>'shift'`, `jsonb_array_elements_text(source_audit)`. `where` lọc dòng. Biểu thức không ra giá trị
 * nào thì ném lỗi, để assert không đúng vì seed rỗng.
 */
async function vietnameseIn(db: Database, table: string, expr: string, where = 'true'): Promise<string[]> {
  const { rows } = await db.query<{ v: string | null }>(`SELECT (${expr})::text AS v FROM ${table} WHERE ${where}`);
  const values = rows.map((r) => r.v).filter((v): v is string => v !== null);
  if (values.length === 0) throw new Error(`Seed không có giá trị nào cho ${table}.${expr}`);
  return values.filter((v) => /[^\x20-\x7e]/.test(v) && !HR_CODES.has(v));
}

test('migration mã tiếng Anh (#219): DB rỗng migrate được tới phiên bản mới nhất', async () => {
  const empty = await openMemoryDatabase();
  try {
    await migrate(empty);
    const { rows } = await empty.query<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(rows[0]!.v).toBe(MIGRATIONS.length);
  } finally {
    await empty.close();
  }
});

describe('migration mã tiếng Anh (#219): DB dữ liệu cũ', () => {
  let db: Database;

  beforeEach(async () => {
    db = await openMemoryDatabase();
    await migrateTo(db, ENGLISH_CODES_VERSION - 1);
    await seedOldFormat(db);
    await migrate(db);
  });

  afterEach(async () => {
    await db.close();
  });

  test('migrate được qua migration mã tiếng Anh, không mất dòng nào', async () => {
    const { rows } = await db.query<{ v: number }>('SELECT MAX(version) AS v FROM schema_version');
    expect(rows[0]!.v).toBeGreaterThanOrEqual(ENGLISH_CODES_VERSION);
    const count = async (table: string) => (await db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0]!.n;
    expect({
      requests: await count('requests'),
      adjustment_logs: await count('adjustment_logs'),
      attendance_records: await count('attendance_records'),
      leaves: await count('leaves'),
      bot_state: await count('bot_state'),
      notifications: await count('notifications'),
    }).toEqual({ requests: 7, adjustment_logs: 8, attendance_records: 5, leaves: 3, bot_state: 7, notifications: 7 });
  });

  test('ca vắng đang mở vẫn khớp log, thẻ Nhóm Admin và thông báo của nó', async () => {
    const { rows } = await db.query<{ request_id: string; logs: number; card: string; notification: string }>(
      `SELECT r.request_id,
         (SELECT COUNT(*)::int FROM adjustment_logs l WHERE l.record_id = r.request_id) AS logs,
         b.key AS card, n.key AS notification
       FROM requests r
       JOIN bot_state b ON b.intent->>'requestId' = r.request_id AND b.card_kind = 'ABSENT_SHIFT'
       JOIN notifications n ON n.key = b.key
       WHERE r.type = 'ABSENT_SHIFT' AND r.work_date = '2026-12-07' AND r.personnel_id = 'TNM008'`,
    );
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row!.logs).toBe(2);
    expect(row!.card).toBe(`CARD-2026-12-07-ABSENT_SHIFT-${row!.request_id}-ADMIN_CHAT`);
    expect(row!.notification).toBe(row!.card);
  });

  test('cột vốn là mã tiếng Anh vẫn không có chữ tiếng Việt', async () => {
    expect(await vietnameseIn(db, 'requests', 'type')).toEqual([]);
    expect(await vietnameseIn(db, 'adjustment_logs', 'field')).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', 'card_kind')).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', "intent->>'kind'")).toEqual([]);
    expect(await vietnameseIn(db, 'notifications', 'kind')).toEqual([]);
  });

  test('Ca và nửa ngày nghỉ phép (#221): mã đơn, ca của đơn và nửa ngày nghỉ là MORNING / AFTERNOON / FULL_DAY', async () => {
    const requests = await db.query<{ request_id: string; shift: string | null }>(
      'SELECT request_id, shift FROM requests ORDER BY request_id COLLATE "C"',
    );
    expect(requests.rows.map((r) => [r.request_id, r.shift])).toEqual([
      ['REQ-20261202-TNM010-LATE_GRACE-MORNING', 'MORNING'],
      ['REQ-20261203-TNM009-MISSING_PUNCH-AFTERNOON', 'AFTERNOON'],
      ['REQ-20261204-TNM008-NO_LOGWORK', null],
      ['REQ-20261204-TNM009-ABSENT_SHIFT-MORNING', 'MORNING'],
      ['REQ-20261207-TNM008-ABSENT_SHIFT-AFTERNOON', 'AFTERNOON'],
      ['REQ-20261207-TNM008-ABSENT_SHIFT-MORNING', 'MORNING'],
      ['REQ-20261207-TNM009-LATE_GRACE-MORNING', 'MORNING'],
    ]);
    const leaves = await db.query<{ personnel_id: string; half: string }>('SELECT personnel_id, half FROM leaves ORDER BY personnel_id');
    expect(leaves.rows.map((r) => [r.personnel_id, r.half])).toEqual([
      ['TNM008', 'MORNING'],
      ['TNM010', 'FULL_DAY'],
      ['TNM011', 'AFTERNOON'],
    ]);
    expect(await vietnameseIn(db, 'requests', 'request_id')).toEqual([]);
    expect(await vietnameseIn(db, 'requests', 'shift')).toEqual([]);
    expect(await vietnameseIn(db, 'leaves', 'half')).toEqual([]);
  });

  test('Ca (#221): log điều chỉnh của đơn vẫn trỏ đúng đơn, mã ghi không còn chữ tiếng Việt', async () => {
    const orphans = await db.query<{ record_id: string }>(
      `SELECT record_id FROM adjustment_logs WHERE record_id LIKE 'REQ-%' AND record_id NOT IN (SELECT request_id FROM requests)`,
    );
    expect(orphans.rows).toEqual([]);
    const { rows } = await db.query<{ record_id: string; n: number }>(
      'SELECT record_id, COUNT(*)::int AS n FROM adjustment_logs GROUP BY record_id ORDER BY record_id COLLATE "C"',
    );
    expect(rows.map((r) => [r.record_id, r.n])).toEqual([
      ['ATT-20261207-TNM009', 1],
      ['REQ-20261203-TNM009-MISSING_PUNCH-AFTERNOON', 1],
      ['REQ-20261204-TNM008-NO_LOGWORK', 1],
      ['REQ-20261204-TNM009-ABSENT_SHIFT-MORNING', 1],
      ['REQ-20261207-TNM008-ABSENT_SHIFT-AFTERNOON', 2],
      ['REQ-20261207-TNM008-ABSENT_SHIFT-MORNING', 1],
      ['REQ-20261207-TNM009-LATE_GRACE-MORNING', 1],
    ]);
    expect(await vietnameseIn(db, 'adjustment_logs', 'record_id')).toEqual([]);
  });

  test('Ca (#221): khóa thẻ, Ca và mã đơn trong intent là mã mới; thẻ và thông báo vẫn cùng khóa, intent trỏ đơn có thật', async () => {
    // Khóa thẻ báo cáo (kỳ báo cáo) do test của #225 kiểm.
    const notReport = "card_kind <> 'REPORT'";
    const { rows } = await db.query<{ key: string; shift: string | null; request_id: string | null }>(
      `SELECT key, intent->>'shift' AS shift, intent->>'requestId' AS request_id FROM bot_state WHERE ${notReport}
       ORDER BY key COLLATE "C"`,
    );
    expect(rows.map((r) => [r.key, r.shift, r.request_id])).toEqual([
      ['CARD-2026-12-07-ABSENT_DIGEST-AFTERNOON-TNM002', 'AFTERNOON', null],
      [
        'CARD-2026-12-07-ABSENT_SHIFT-REQ-20261207-TNM008-ABSENT_SHIFT-AFTERNOON-ADMIN_CHAT',
        'AFTERNOON',
        'REQ-20261207-TNM008-ABSENT_SHIFT-AFTERNOON',
      ],
      ['CARD-2026-12-07-ADMIN_ALERT-CARD-UPDATE-REQ-20261207-TNM009-LATE_GRACE-MORNING-1765072800000-TNM001', null, null],
      [
        'CARD-2026-12-07-APPROVAL-REQ-20261207-TNM009-LATE_GRACE-MORNING-ADMIN_CHAT',
        null,
        'REQ-20261207-TNM009-LATE_GRACE-MORNING',
      ],
      ['CARD-2026-12-07-CHECK_IN-MORNING-TNM008', 'MORNING', null],
    ]);
    const unmatched = await db.query<{ key: string }>(
      `SELECT key FROM bot_state WHERE key NOT IN (SELECT key FROM notifications)
       UNION ALL SELECT key FROM bot_state WHERE intent ? 'requestId' AND intent->>'requestId' NOT IN (SELECT request_id FROM requests)`,
    );
    expect(unmatched.rows).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', 'key', notReport)).toEqual([]);
    expect(await vietnameseIn(db, 'notifications', 'key', "kind <> 'REPORT'")).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', "intent->>'shift'")).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', "intent->>'requestId'")).toEqual([]);
    expect(await vietnameseIn(db, 'bot_state', "intent->>'alertId'", "card_kind = 'ADMIN_ALERT'")).toEqual([]);
  });

  test('Ca (#221): thẻ ca vắng gửi trước migration được cập nhật, không gửi trùng, ở lần gửi sau cho cùng đơn', async () => {
    const clock = { now: () => new Date('2026-12-07T03:00:00Z') };
    const notifications = new PgNotificationRepo(db, clock);
    const sender = new NotificationSender({
      employees: new PgEmployeeRepo(db),
      notifications,
      baseUrl: 'https://hr.example.com',
      adminChatId: '19:admin@thread.v2',
    });
    const workDate = parseLocalDate('2026-12-07');
    const target = { kind: 'adminChat' } as const;
    const intent: CardIntent = {
      kind: 'ABSENT_SHIFT',
      workDate,
      requestId: requestIdOf('ABSENT_SHIFT', workDate, 'TNM008', 'AFTERNOON'),
      personnelId: 'TNM008',
      name: 'Nguyễn Văn A',
      shift: 'AFTERNOON',
      outcome: null,
    };

    expect(await new PgBotStateRepo(db, clock).getCard(cardKey(target, intent))).not.toBeNull();
    await sender.send(target, intent);
    await sender.update(target, { ...intent, outcome: { status: 'Checked in', by: null, at: clock.now() } });

    const { rows } = await db.query<{ key: string; message_id: string | null; revision: number }>(
      `SELECT key, message_id, revision FROM notifications WHERE kind = 'ABSENT_SHIFT'`,
    );
    expect(rows).toEqual([{ key: cardKey(target, intent), message_id: 'M1', revision: 1 }]);
  });

  test('Ca (#221): link /duyet/ và mã đơn trong thẻ đã dựng, kể cả thẻ chờ gửi, trỏ mã đơn mới', async () => {
    const { rows } = await db.query<{ kind: string; status: string; url: string | null; text: string }>(
      `SELECT kind, status, card#>>'{actions,0,url}' AS url, card#>>'{body,-1,text}' AS text FROM notifications
       WHERE kind IN ('ABSENT_SHIFT', 'APPROVAL', 'ADMIN_ALERT') ORDER BY kind`,
    );
    expect(rows).toEqual([
      {
        kind: 'ABSENT_SHIFT',
        status: 'SENT',
        url: 'https://hr.example.com/duyet/REQ-20261207-TNM008-ABSENT_SHIFT-AFTERNOON',
        text: 'Ca chiều vắng',
      },
      { kind: 'ADMIN_ALERT', status: 'SENT', url: null, text: 'Request REQ-20261207-TNM009-LATE_GRACE-MORNING is pending' },
      {
        kind: 'APPROVAL',
        status: 'QUEUED',
        url: 'https://hr.example.com/duyet/REQ-20261207-TNM009-LATE_GRACE-MORNING',
        text: 'Ca chiều vắng',
      },
    ]);
  });

  test('trạng thái gửi thẻ và thông báo thành mã (#225)', async () => {
    const statuses = async (table: string) =>
      (await db.query<{ kind: string; status: string }>(`SELECT ${table === 'bot_state' ? 'card_kind' : 'kind'} AS kind, status FROM ${table}`)).rows
        .map((r) => `${r.kind}:${r.status}`)
        .sort();
    expect(await statuses('bot_state')).toEqual([
      'ABSENT_DIGEST:FAILED',
      'ABSENT_SHIFT:SENT',
      'ADMIN_ALERT:SENT',
      'APPROVAL:SENT',
      'CHECK_IN:SENDING',
      'REPORT:SENT',
      'REPORT:SENT',
    ]);
    expect(await statuses('notifications')).toEqual([
      'ABSENT_DIGEST:FAILED',
      'ABSENT_SHIFT:SENT',
      'ADMIN_ALERT:SENT',
      'APPROVAL:QUEUED',
      'CHECK_IN:QUEUED',
      'REPORT:SENT',
      'REPORT:SENT',
    ]);
  });

  test('thông báo đang chờ gửi vẫn được dispatcher gửi sau migration (#225)', async () => {
    const clock = new FakeClock(new Date('2026-12-07T03:00:00Z'));
    const outbox = new PgNotificationRepo(db, clock);
    const sent: string[] = [];
    const flow: FlowClient = {
      post(n) {
        sent.push(n.kind);
        return Promise.resolve({ ok: true, messageId: null });
      },
      update(n) {
        sent.push(n.kind);
        return Promise.resolve({ ok: true });
      },
    };
    const dispatcher = createDispatcher({ outbox, flows: [flow], clock, logger: { info: () => {}, error: () => {} } });
    expect(await dispatcher.drain()).toMatchObject({ sent: 2, failed: 0 });
    expect(sent.sort()).toEqual(['APPROVAL', 'CHECK_IN']);
    expect(await outbox.listPending(10, clock.now())).toEqual([]);
  });

  test('báo cáo ngày, tuần đã gửi trước migration không gửi lại: khóa thẻ khớp (#225)', async () => {
    const clock = new FakeClock(new Date('2026-12-07T11:00:00Z'));
    const botState = new PgBotStateRepo(db, clock);
    const workDate = parseLocalDate('2026-12-07');
    const reports: [string, CardIntent][] = [
      ['TNM001', { kind: 'REPORT', workDate, period: 'DAILY', audience: { role: 'Admin' } }],
      ['TNM002', { kind: 'REPORT', workDate, period: 'WEEKLY', audience: { role: 'Head', unit: { id: '3', name: 'Dev' } } }],
    ];
    for (const [personnelId, intent] of reports) {
      const entry = await botState.getCard(cardKey({ kind: 'person', personnelId }, intent));
      expect(entry).toMatchObject({ status: 'SENT', intent: { period: (intent as { period: string }).period } });
      expect(shouldSend(entry!, { mode: 'bootstrap', now: clock.now() })).toBe(false);
    }
    expect(await vietnameseIn(db, 'notifications', 'key', "kind = 'REPORT'")).toEqual([]);
  });

  test('Nguồn mốc và nguồn log điều chỉnh là mã (#224)', async () => {
    const audits = await db.query<{ record_id: string; source_audit: unknown }>(
      'SELECT record_id, source_audit FROM attendance_records ORDER BY record_id',
    );
    expect(Object.fromEntries(audits.rows.map((r) => [r.record_id, r.source_audit]))).toEqual({
      'ATT-20261202-TNM008': ['SELF'],
      'ATT-20261203-TNM008': [],
      'ATT-20261204-TNM008': [],
      'ATT-20261207-TNM008': ['SELF'],
      'ATT-20261207-TNM009': ['SELF', 'ADMIN_PROXY'],
    });
    const sources = await db.query<{ source: string }>('SELECT source FROM adjustment_logs ORDER BY id');
    expect(sources.rows.map((r) => r.source)).toEqual([
      'ADMIN_DECISION',
      'ADMIN_DECISION',
      'REOPENED',
      'ADMIN_DECISION',
      'ABSENCE_CANCELLED',
      'HAS_LOGWORK',
      'ADMIN_DECISION',
      'ADMIN_PROXY',
    ]);
    expect(await vietnameseIn(db, 'attendance_records', 'jsonb_array_elements_text(source_audit)')).toEqual([]);
    expect(await vietnameseIn(db, 'adjustment_logs', 'source')).toEqual([]);
  });

  test('trạng thái ca và trạng thái logwork (#223) là mã mới, ca nghỉ là mã HR', async () => {
    const { rows } = await db.query<{ record_id: string; s1: string | null; s2: string | null; lw: string | null }>(
      `SELECT record_id, shift1_status AS s1, shift2_status AS s2, logwork_status AS lw
       FROM attendance_records ORDER BY record_id`,
    );
    expect(rows).toEqual([
      { record_id: 'ATT-20261202-TNM008', s1: 'ON_TIME', s2: null, lw: 'READ_ERROR' },
      { record_id: 'ATT-20261203-TNM008', s1: 'L', s2: 'L', lw: 'NOT_REQUIRED' },
      { record_id: 'ATT-20261204-TNM008', s1: 'Ô', s2: 'KL', lw: 'EXPLAINED' },
      { record_id: 'ATT-20261207-TNM008', s1: 'P', s2: 'Ro', lw: 'MISSING' },
      { record_id: 'ATT-20261207-TNM009', s1: 'LATE', s2: 'ON_TIME', lw: 'LOGGED' },
    ]);
    expect(await vietnameseIn(db, 'attendance_records', 'shift1_status')).toEqual([]);
    expect(await vietnameseIn(db, 'attendance_records', 'shift2_status')).toEqual([]);
    expect(await vietnameseIn(db, 'attendance_records', 'logwork_status')).toEqual([]);
  });

  test('không còn chữ tiếng Việt trong mọi cột, mọi khóa #219 đổi, trên toàn bộ seed (trừ mã HR)', async () => {
    const columns: [table: string, expr: string, where?: string][] = [
      ['requests', 'request_id'],
      ['requests', 'shift'],
      ['requests', 'status'],
      ['adjustment_logs', 'record_id'],
      ['adjustment_logs', 'source'],
      ['adjustment_logs', 'old_value', "field = 'Status'"],
      ['adjustment_logs', 'new_value', "field = 'Status'"],
      ['attendance_records', 'shift1_status'],
      ['attendance_records', 'shift2_status'],
      ['attendance_records', 'logwork_status'],
      ['attendance_records', 'jsonb_array_elements_text(source_audit)'],
      ['leaves', 'half'],
      ['bot_state', 'key'],
      ['bot_state', 'status'],
      ['bot_state', "intent->>'shift'"],
      ['bot_state', "intent->>'period'"],
      ['bot_state', "intent->>'requestId'"],
      ['bot_state', "intent->>'alertId'"],
      ['notifications', 'key'],
      ['notifications', 'status'],
    ];
    const left: Record<string, string[]> = {};
    for (const [table, expr, where] of columns) {
      const values = await vietnameseIn(db, table, expr, where);
      if (values.length > 0) left[`${table}.${expr}`] = values;
    }
    expect(left).toEqual({});
  });

  test('trạng thái đơn và giá trị log Status là mã, kể cả giá trị ghép của quyết định ca vắng (#222)', async () => {
    const statuses = await db.query<{ status: string }>('SELECT status FROM requests ORDER BY status');
    expect(statuses.rows.map((r) => r.status)).toEqual([
      'ACCEPTED',
      'CANCELLED',
      'EXPIRED',
      'HAS_LOGWORK',
      'OPEN',
      'PENDING',
      'REJECTED',
    ]);
    const logs = await db.query<{ old_value: string; new_value: string }>(
      "SELECT old_value, new_value FROM adjustment_logs WHERE field = 'Status' ORDER BY id",
    );
    expect(logs.rows.map((r) => [r.old_value, r.new_value])).toEqual([
      ['OPEN', 'ACCEPTED'],
      ['OPEN', 'ACCEPTED'],
      ['ACCEPTED', 'OPEN'],
      ['OPEN', 'PENDING'],
      ['ACCEPTED (P, FULL_DAY, RULE_BREACH)', 'CANCELLED'],
      ['OPEN', 'HAS_LOGWORK'],
      ['OPEN', 'REJECTED'],
    ]);
    expect(await vietnameseIn(db, 'requests', 'status')).toEqual([]);
    expect(await vietnameseIn(db, 'adjustment_logs', 'old_value', "field = 'Status'")).toEqual([]);
    expect(await vietnameseIn(db, 'adjustment_logs', 'new_value', "field = 'Status'")).toEqual([]);
  });
});
