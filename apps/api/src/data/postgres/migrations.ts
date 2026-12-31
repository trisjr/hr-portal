import { systemClock } from '../../shared/clock.js';
import type { Database } from './db.js';

/** Phần tử i là migration version i+1. Chỉ thêm vào cuối, không sửa migration đã phát hành. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE employees (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    unit text,
    role text NOT NULL,
    click_up_user_id text,
    attendance_required boolean NOT NULL,
    logwork_required boolean NOT NULL,
    active boolean NOT NULL,
    start_date date NOT NULL,
    end_date date,
    unit_history text
  );
  CREATE UNIQUE INDEX employees_personnel_id ON employees (personnel_id);
  CREATE UNIQUE INDEX employees_email ON employees (lower(email));

  CREATE TABLE leaves (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    date date NOT NULL,
    type text NOT NULL,
    half text NOT NULL
  );
  CREATE UNIQUE INDEX leaves_key ON leaves (personnel_id, date, type, half);
  CREATE INDEX leaves_date ON leaves (date);

  CREATE TABLE holidays (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    date date NOT NULL,
    name text NOT NULL
  );
  CREATE UNIQUE INDEX holidays_date ON holidays (date);

  CREATE TABLE attendance_records (
    record_id text PRIMARY KEY,
    work_date date NOT NULL,
    personnel_id text NOT NULL,
    full_name text NOT NULL,
    unit text,
    in_morning timestamptz,
    out_morning timestamptz,
    in_afternoon timestamptz,
    out_afternoon timestamptz,
    shift1_status text,
    shift2_status text,
    daily_code text,
    late_minutes integer NOT NULL,
    early_minutes integer NOT NULL,
    shortfall_minutes integer NOT NULL,
    ot_minutes integer NOT NULL,
    is_compensated boolean NOT NULL,
    logwork_status text,
    click_up_tasks text,
    source_audit jsonb NOT NULL,
    flags jsonb NOT NULL
  );
  CREATE INDEX attendance_records_work_date ON attendance_records (work_date);
  CREATE INDEX attendance_records_person_date ON attendance_records (personnel_id, work_date);

  CREATE TABLE requests (
    request_id text PRIMARY KEY,
    type text NOT NULL,
    personnel_id text NOT NULL,
    work_date date NOT NULL,
    shift text,
    reason text NOT NULL,
    note text,
    pre_notified boolean NOT NULL,
    status text NOT NULL,
    approver text,
    decided_by text,
    decided_at timestamptz,
    submit_deadline timestamptz,
    ot_start timestamptz,
    ot_end timestamptz,
    created_at timestamptz NOT NULL
  );
  CREATE INDEX requests_work_date ON requests (work_date);
  CREATE INDEX requests_status ON requests (status);

  CREATE TABLE adjustment_logs (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL,
    actor text NOT NULL,
    subject text NOT NULL,
    source text NOT NULL,
    record_id text NOT NULL,
    field text NOT NULL,
    old_value text,
    new_value text,
    reason text
  );
  CREATE INDEX adjustment_logs_at ON adjustment_logs (at);

  CREATE TABLE bot_state (
    key text PRIMARY KEY,
    work_date date NOT NULL,
    card_kind text NOT NULL,
    status text NOT NULL,
    target jsonb NOT NULL,
    intent jsonb NOT NULL,
    conversation_id text,
    activity_id text,
    error text,
    updated_at timestamptz NOT NULL
  );
  CREATE INDEX bot_state_work_date ON bot_state (work_date);

  CREATE TABLE notifications (
    key text PRIMARY KEY,
    recipient text NOT NULL,
    kind text NOT NULL,
    work_date date NOT NULL,
    card jsonb,
    status text NOT NULL,
    error text,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
  );
  CREATE INDEX notifications_due ON notifications (status, next_attempt_at);
  CREATE INDEX notifications_work_date ON notifications (work_date);

  CREATE TABLE exports (
    file_name text PRIMARY KEY,
    created_at timestamptz NOT NULL
  );

  CREATE TABLE login_tokens (
    token_hash text PRIMARY KEY,
    email text NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL
  );
  CREATE INDEX login_tokens_email ON login_tokens (email);

  CREATE TABLE login_attempts (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scope text NOT NULL CHECK (scope IN ('email', 'ip')),
    key text NOT NULL,
    at timestamptz NOT NULL
  );
  CREATE INDEX login_attempts_lookup ON login_attempts (scope, key, at);
  `,
  // Gỡ OT và báo trước đi muộn (issue #32).
  `
  ALTER TABLE requests DROP COLUMN pre_notified, DROP COLUMN ot_start, DROP COLUMN ot_end;
  ALTER TABLE attendance_records DROP COLUMN ot_minutes;
  `,
  // Admin quyết mọi đơn: phiên bản cho kiểm tra lạc quan (issue #34).
  `
  ALTER TABLE requests ADD COLUMN version integer NOT NULL DEFAULT 0;
  `,
  // Nhóm Admin: thẻ gửi vào group chat, lưu ID tin Teams để cập nhật thẻ sau khi quyết (issue #35).
  `
  ALTER TABLE notifications
    ADD COLUMN target text NOT NULL DEFAULT 'user',
    ADD COLUMN message_id text,
    ADD COLUMN revision integer NOT NULL DEFAULT 0;
  `,
  // Ca vắng: quyết định của Admin (mã P/KL/Ro, Full day, vi phạm nội quy) (issue #36).
  `
  ALTER TABLE requests ADD COLUMN absence jsonb;
  `,
  // Logwork nhập trên site (ADR 0003, issue #58).
  `
  CREATE TABLE logwork_entries (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    work_date date NOT NULL,
    category text NOT NULL,
    content text NOT NULL,
    status text NOT NULL
  );
  CREATE INDEX logwork_entries_person_date ON logwork_entries (personnel_id, work_date);
  `,
  // Hạng mục logwork do Admin quản lý trên site, thay biến LOGWORK_CATEGORIES (issue #67).
  `
  CREATE TABLE logwork_categories (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL,
    active boolean NOT NULL,
    position integer NOT NULL
  );
  CREATE UNIQUE INDEX logwork_categories_name ON logwork_categories (lower(name));
  `,
  // Bỏ ClickUp: `LogworkRequired` một mình quyết ai phải logwork (issue #63).
  `
  ALTER TABLE employees DROP COLUMN click_up_user_id;
  `,
  // Dòng logwork có giờ và link, không có trạng thái (issue #70). Chưa cutover production nên không chuyển dữ liệu.
  `
  ALTER TABLE logwork_entries DROP COLUMN status;
  ALTER TABLE logwork_entries ADD COLUMN added_at timestamptz NOT NULL DEFAULT now();
  ALTER TABLE logwork_entries ALTER COLUMN added_at DROP DEFAULT;
  ALTER TABLE logwork_entries ADD COLUMN links jsonb NOT NULL DEFAULT '[]';
  `,
  // Danh mục Unit; nhân viên và chấm công tham chiếu bằng id (ADR 0004, issue #87). Production chưa có dữ liệu.
  `
  CREATE TABLE units (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL,
    active boolean NOT NULL
  );
  CREATE UNIQUE INDEX units_name ON units (lower(name));
  ALTER TABLE employees DROP COLUMN unit;
  ALTER TABLE employees ADD COLUMN unit_id integer REFERENCES units (id);
  ALTER TABLE attendance_records DROP COLUMN unit;
  ALTER TABLE attendance_records ADD COLUMN unit_id integer REFERENCES units (id);
  `,
  // Tên ngắn của nhân viên, dùng trong tên task Bản lưu ClickUp (ADR 0005, issue #105).
  `
  ALTER TABLE employees ADD COLUMN short_name text;
  CREATE UNIQUE INDEX employees_short_name ON employees (lower(short_name)) WHERE short_name IS NOT NULL;
  `,
  // Folder ClickUp của Unit, nơi chứa bản lưu ClickUp (ADR 0005, issue #106).
  `
  ALTER TABLE units ADD COLUMN click_up_folder_id text;
  `,
  // Sync ClickUp: cờ bật của từng người, bản lưu ClickUp và trạng thái sync theo người, tuần (ADR 0005, issue #107).
  `
  ALTER TABLE employees ADD COLUMN click_up_sync_enabled boolean NOT NULL DEFAULT false;
  CREATE TABLE click_up_archives (
    personnel_id text NOT NULL,
    iso_week text NOT NULL,
    category text NOT NULL,
    task_id text NOT NULL,
    list_id text NOT NULL,
    url text NOT NULL,
    PRIMARY KEY (personnel_id, iso_week, category)
  );
  CREATE TABLE click_up_sync_status (
    personnel_id text NOT NULL,
    iso_week text NOT NULL,
    at timestamptz NOT NULL,
    outcome text NOT NULL,
    error text,
    PRIMARY KEY (personnel_id, iso_week)
  );
  `,
  // Nguồn của từng mốc kèm Thiết bị bấm (ADR 0007, issue #133). Bản ghi cũ để trống: mốc ghi trước khi có tính năng.
  `
  ALTER TABLE attendance_records ADD COLUMN punch_origins jsonb NOT NULL DEFAULT '{}';
  `,
  // Dấu băm dòng Bảng giờ flow đã nhận, để mỗi đêm chỉ gửi dòng đổi (ADR 0008, issue #150).
  `
  CREATE TABLE timesheet_hashes (
    key text PRIMARY KEY,
    hash text NOT NULL
  );
  `,
  // Ghi chú mốc của từng mốc (ADR 0009, issue #154). Bản ghi cũ để trống: không mốc nào có ghi chú.
  `
  ALTER TABLE attendance_records ADD COLUMN punch_notes jsonb NOT NULL DEFAULT '{}';
  `,
  // Token cá nhân cho agent AI ghi logwork qua MCP (ADR 0010, issue #162). Chỉ lưu SHA-256 của token.
  `
  CREATE TABLE personal_access_tokens (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    name text NOT NULL,
    token_hash text NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    last_used_at timestamptz
  );
  CREATE UNIQUE INDEX personal_access_tokens_hash ON personal_access_tokens (token_hash);
  CREATE INDEX personal_access_tokens_owner ON personal_access_tokens (personnel_id);
  `,
  // Nơi thêm dòng logwork: site hay MCP, token cá nhân và requestId của agent (ADR 0010, issue #164). Dòng cũ là site.
  // requestId không trùng trong dòng của một người; NULL không tính trùng nên dòng site không vướng.
  `
  ALTER TABLE logwork_entries ADD COLUMN source text NOT NULL DEFAULT 'site' CHECK (source IN ('site', 'mcp'));
  ALTER TABLE logwork_entries ADD COLUMN token_id text;
  ALTER TABLE logwork_entries ADD COLUMN request_id text;
  CREATE UNIQUE INDEX logwork_entries_request ON logwork_entries (personnel_id, request_id);
  `,
  // Bản nháp logwork: dòng agent ghi ngoài ca, chờ chủ xác nhận (ADR 0011, issue #174). Bảng riêng, dòng logwork giữ
  // nguyên không trạng thái.
  `
  CREATE TABLE logwork_drafts (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    work_date date NOT NULL,
    created_at timestamptz NOT NULL,
    category text NOT NULL,
    content text NOT NULL,
    links jsonb NOT NULL,
    token_id text NOT NULL,
    request_id text NOT NULL
  );
  CREATE UNIQUE INDEX logwork_drafts_request ON logwork_drafts (personnel_id, request_id);
  CREATE INDEX logwork_drafts_person_date ON logwork_drafts (personnel_id, work_date);
  `,
  // Bản nháp logwork không mang ngày: xác nhận thì dòng thuộc ngày xác nhận (ADR 0011, issue #179). Giữ cột cũ, thôi
  // đọc, thôi ghi.
  `
  ALTER TABLE logwork_drafts ALTER COLUMN work_date DROP NOT NULL;
  `,
  // Giá trị lưu trữ là mã tiếng Anh (ADR 0014, issue #219): đổi tại chỗ giá trị enum, mã đơn và khóa thẻ của dữ liệu cũ.
  // Test: english-codes-migration.test.ts.
  `
  -- #221: Ca Sáng/Chiều thành MORNING/AFTERNOON, nửa ngày nghỉ phép thêm Cả ngày thành FULL_DAY. Mã đơn và khóa thẻ
  -- ghép Ca sau dấu \`-\` (\`REQ-…-ABSENT_SHIFT-Sáng\`, \`CARD-…-CHECK_IN-Sáng-…\`) nên đổi đoạn \`-Sáng\`, \`-Chiều\`.
  UPDATE requests SET
    shift = CASE shift WHEN 'Sáng' THEN 'MORNING' WHEN 'Chiều' THEN 'AFTERNOON' ELSE shift END,
    request_id = replace(replace(request_id, '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON');
  UPDATE adjustment_logs SET record_id = replace(replace(record_id, '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON')
    WHERE record_id LIKE 'REQ-%';
  UPDATE leaves SET
    half = CASE half WHEN 'Cả ngày' THEN 'FULL_DAY' WHEN 'Sáng' THEN 'MORNING' WHEN 'Chiều' THEN 'AFTERNOON' ELSE half END;
  UPDATE notifications SET key = replace(replace(key, '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON');
  -- Thẻ đã dựng mang mã đơn trong link \`/duyet/\` (đã encodeURIComponent) và trong lời cảnh báo cập nhật thẻ: đổi để
  -- thông báo chờ gửi không trỏ mã cũ. Chữ hiển thị khác giữ nguyên.
  UPDATE notifications SET card = replace(replace(replace(replace(card::text,
    '-S%C3%A1ng', '-MORNING'), '-Chi%E1%BB%81u', '-AFTERNOON'), '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON')::jsonb;
  UPDATE bot_state SET
    key = replace(replace(key, '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON'),
    intent = intent
      || CASE intent->>'shift' WHEN 'Sáng' THEN '{"shift":"MORNING"}'::jsonb WHEN 'Chiều' THEN '{"shift":"AFTERNOON"}'::jsonb
         ELSE '{}'::jsonb END
      || CASE WHEN intent ? 'requestId'
         THEN jsonb_build_object('requestId', replace(replace(intent->>'requestId', '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON'))
         ELSE '{}'::jsonb END
      -- Cảnh báo cập nhật thẻ đơn mang mã đơn trong alertId và message.
      || CASE WHEN intent ? 'alertId'
         THEN jsonb_build_object(
           'alertId', replace(replace(intent->>'alertId', '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON'),
           'message', replace(replace(intent->>'message', '-Sáng', '-MORNING'), '-Chiều', '-AFTERNOON'))
         ELSE '{}'::jsonb END;
  -- Trạng thái gửi thẻ và thông báo (#225).
  UPDATE bot_state SET status = CASE status
    WHEN 'Đang gửi' THEN 'SENDING' WHEN 'Đã gửi' THEN 'SENT' WHEN 'Lỗi' THEN 'FAILED' ELSE status END;
  UPDATE notifications SET status = CASE status
    WHEN 'Chờ gửi' THEN 'QUEUED' WHEN 'Đã gửi' THEN 'SENT' WHEN 'Lỗi' THEN 'FAILED' ELSE status END;
  -- Kỳ báo cáo trong khóa và intent thẻ REPORT (#225).
  UPDATE bot_state SET
    key = replace(replace(key, '-REPORT-Ngày-', '-REPORT-DAILY-'), '-REPORT-Tuần-', '-REPORT-WEEKLY-'),
    intent = jsonb_set(intent, '{period}', to_jsonb(CASE intent->>'period' WHEN 'Ngày' THEN 'DAILY' WHEN 'Tuần' THEN 'WEEKLY' ELSE intent->>'period' END))
  WHERE card_kind = 'REPORT';
  UPDATE notifications SET
    key = replace(replace(key, '-REPORT-Ngày-', '-REPORT-DAILY-'), '-REPORT-Tuần-', '-REPORT-WEEKLY-')
  WHERE kind = 'REPORT';
  -- Nguồn mốc (#224): phần tử trong mảng source_audit, giữ thứ tự.
  UPDATE attendance_records SET source_audit = (
    SELECT jsonb_agg(CASE e WHEN 'Tự bấm Teams' THEN 'SELF' ELSE e END ORDER BY i)
    FROM jsonb_array_elements_text(source_audit) WITH ORDINALITY AS t(e, i)
  )
  WHERE source_audit @> '["Tự bấm Teams"]';
  -- Nguồn log điều chỉnh (#224); ADMIN_PROXY giữ nguyên.
  UPDATE adjustment_logs SET source = CASE source
    WHEN 'Admin xử lý' THEN 'ADMIN_DECISION'
    WHEN 'Mở lại' THEN 'REOPENED'
    WHEN 'Hủy ca vắng' THEN 'ABSENCE_CANCELLED'
    WHEN 'Có logwork' THEN 'HAS_LOGWORK'
  END
  WHERE source IN ('Admin xử lý', 'Mở lại', 'Hủy ca vắng', 'Có logwork');
  -- #223: trạng thái ca (ca nghỉ thành mã HR) và trạng thái logwork của bản ghi chấm công.
  CREATE TEMP TABLE shift_status_codes (old text PRIMARY KEY, new text NOT NULL) ON COMMIT DROP;
  INSERT INTO shift_status_codes VALUES
    ('Đúng giờ', 'ON_TIME'), ('Muộn', 'LATE'), ('Nghỉ phép (P)', 'P'), ('Nghỉ ốm (Ô)', 'Ô'),
    ('Nghỉ không lương (KL)', 'KL'), ('Nghỉ lễ (L)', 'L'), ('Vắng (Ro)', 'Ro');
  UPDATE attendance_records a SET shift1_status = c.new FROM shift_status_codes c WHERE a.shift1_status = c.old;
  UPDATE attendance_records a SET shift2_status = c.new FROM shift_status_codes c WHERE a.shift2_status = c.old;
  UPDATE attendance_records SET logwork_status = CASE logwork_status
    WHEN 'Có' THEN 'LOGGED' WHEN 'Không' THEN 'MISSING' WHEN 'Đã giải trình' THEN 'EXPLAINED'
    WHEN 'Lỗi đọc' THEN 'READ_ERROR' WHEN 'Không áp dụng' THEN 'NOT_REQUIRED' ELSE logwork_status END;
  -- Trạng thái đơn (#222).
  UPDATE requests SET status = CASE status
    WHEN 'Chờ duyệt' THEN 'OPEN'
    WHEN 'Tạm hoãn' THEN 'PENDING'
    WHEN 'Đã duyệt' THEN 'ACCEPTED'
    WHEN 'Từ chối' THEN 'REJECTED'
    WHEN 'Quá hạn' THEN 'EXPIRED'
    WHEN 'Đã hủy' THEN 'CANCELLED'
    WHEN 'Đã có logwork' THEN 'HAS_LOGWORK'
    ELSE status
  END;
  -- Giá trị cũ/mới của log Status (#222): trạng thái đơn, có thể kèm quyết định ca vắng trong ngoặc,
  -- vd. 'Đã duyệt (P, Cả ngày, Vi phạm nội quy)' thành 'ACCEPTED (P, FULL_DAY, RULE_BREACH)'.
  UPDATE adjustment_logs SET
    old_value = (
      SELECT replace(replace(regexp_replace(old_value, '^' || o, n), 'Cả ngày', 'FULL_DAY'), 'Vi phạm nội quy', 'RULE_BREACH')
      FROM (VALUES ('Chờ duyệt', 'OPEN'), ('Tạm hoãn', 'PENDING'), ('Đã duyệt', 'ACCEPTED'), ('Từ chối', 'REJECTED'),
        ('Quá hạn', 'EXPIRED'), ('Đã hủy', 'CANCELLED'), ('Đã có logwork', 'HAS_LOGWORK'), ('', '')) AS m(o, n)
      WHERE old_value LIKE o || '%' ORDER BY length(o) DESC LIMIT 1
    ),
    new_value = (
      SELECT replace(replace(regexp_replace(new_value, '^' || o, n), 'Cả ngày', 'FULL_DAY'), 'Vi phạm nội quy', 'RULE_BREACH')
      FROM (VALUES ('Chờ duyệt', 'OPEN'), ('Tạm hoãn', 'PENDING'), ('Đã duyệt', 'ACCEPTED'), ('Từ chối', 'REJECTED'),
        ('Quá hạn', 'EXPIRED'), ('Đã hủy', 'CANCELLED'), ('Đã có logwork', 'HAS_LOGWORK'), ('', '')) AS m(o, n)
      WHERE new_value LIKE o || '%' ORDER BY length(o) DESC LIMIT 1
    )
  WHERE field = 'Status';
  `,
  // Ngày làm thay: Thứ 7 hoặc CN cả công ty đi làm (ADR 0015, issue #234). Không trùng ngày với Ngày lễ: repo kiểm tra.
  `
  CREATE TABLE swap_workdays (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    date date NOT NULL,
    name text NOT NULL
  );
  CREATE UNIQUE INDEX swap_workdays_date ON swap_workdays (date);
  `,
  // Mã ClickUp của hạng mục logwork (issue #244): không bắt buộc, không trùng (không phân biệt hoa thường).
  `
  ALTER TABLE logwork_categories ADD COLUMN code text;
  CREATE UNIQUE INDEX logwork_categories_code ON logwork_categories (lower(code));
  `,
  // Mô tả của hạng mục logwork (issue #245): chữ thuần, không bắt buộc.
  `
  ALTER TABLE logwork_categories ADD COLUMN description text;
  `,
  // Chi tiết dòng logwork (issue #291): chữ thuần, không bắt buộc. Dòng cũ để NULL.
  `
  ALTER TABLE logwork_entries ADD COLUMN detail text;
  `,
  // Chi tiết dòng logwork trên bản nháp (issue #292): xác nhận thì đi theo sang dòng. Bản nháp cũ để NULL.
  `
  ALTER TABLE logwork_drafts ADD COLUMN detail text;
  `,
  // Hạng mục logwork gọi là dự án logwork (issue #299): chỉ đổi tên, không đổi dữ liệu. Repo nhận ra mã trùng theo tên
  // index `logwork_projects_code`.
  `
  ALTER TABLE logwork_categories RENAME TO logwork_projects;
  ALTER INDEX logwork_categories_pkey RENAME TO logwork_projects_pkey;
  ALTER INDEX logwork_categories_name RENAME TO logwork_projects_name;
  ALTER INDEX logwork_categories_code RENAME TO logwork_projects_code;
  ALTER SEQUENCE logwork_categories_id_seq RENAME TO logwork_projects_id_seq;
  ALTER TABLE logwork_entries RENAME COLUMN category TO project;
  ALTER TABLE logwork_drafts RENAME COLUMN category TO project;
  ALTER TABLE click_up_archives RENAME COLUMN category TO project;
  `,
  // Tài khoản ClickUp đã khớp theo email của từng người, để gán bản lưu ClickUp (ADR 0016, issue #311).
  `
  CREATE TABLE click_up_user_links (
    personnel_id text PRIMARY KEY,
    email text NOT NULL,
    click_up_user_id text NOT NULL,
    matched_at timestamptz NOT NULL
  );
  `,
  // Lúc HR Portal đóng bản lưu ClickUp của tuần đã qua (ADR 0017). Bản lưu cũ để NULL.
  `
  ALTER TABLE click_up_archives ADD COLUMN closed_at timestamptz;
  `,
  // Nhóm dự án: ID group chat Teams của dự án (ADR 0018, issue #325). Dự án cũ để NULL.
  `
  ALTER TABLE logwork_projects ADD COLUMN chat_id text;
  `,
  // Quyền gửi Tin agent của token cá nhân (ADR 0018, issue #326). Token cũ không có quyền.
  `
  ALTER TABLE personal_access_tokens ADD COLUMN can_send_messages boolean NOT NULL DEFAULT false;
  `,
  // Tin agent (ADR 0018, issue #327): người gửi, token và nguyên văn agent đã gửi; thông báo khác để NULL.
  `
  ALTER TABLE notifications
    ADD COLUMN sender_id text,
    ADD COLUMN token_id text,
    ADD COLUMN agent_input jsonb;
  `,
  // Đếm Tin agent trong 5 phút gần nhất ở mỗi lượt gửi (issue #329).
  `
  CREATE INDEX notifications_agent_messages ON notifications (created_at) WHERE kind = 'AGENT_MESSAGE';
  `,
  // Quyền quản lý Ngày lễ của token cá nhân (ADR 0020, issue #343). Token cũ không có quyền.
  `
  ALTER TABLE personal_access_tokens ADD COLUMN can_manage_holidays boolean NOT NULL DEFAULT false;
  `,
  // Quyền quản lý Dự án logwork của token cá nhân (ADR 0021, issue #346). Token cũ không có quyền.
  `
  ALTER TABLE personal_access_tokens ADD COLUMN can_manage_projects boolean NOT NULL DEFAULT false;
  `,
  // Các lượt gửi Mail nhắc đi muộn (ADR 0019, issue #337): mỗi lần HR bấm Send một dòng, giữ nguyên văn mail đã gửi.
  `
  CREATE TABLE late_reminder_sends (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    personnel_id text NOT NULL,
    month text NOT NULL,
    recipient text NOT NULL,
    cc jsonb NOT NULL,
    subject text NOT NULL,
    html text NOT NULL,
    sent_by text NOT NULL,
    started_at timestamptz NOT NULL,
    result text NOT NULL CHECK (result IN ('SENDING', 'SENT', 'FAILED', 'UNKNOWN'))
  );
  CREATE INDEX late_reminder_sends_latest ON late_reminder_sends (month, personnel_id, id);
  `,
];

/** Khóa advisory để hai tiến trình không cùng chạy migration. */
const MIGRATE_LOCK = 4_801_001;

export const NO_SCHEMA_MESSAGE =
  'Cơ sở dữ liệu chưa có schema. Tạo bằng: pnpm --filter @hr-portal/api import:hr --employees <file> --apply';

/**
 * Áp các migration chưa chạy trong một giao dịch. DB mới hơn code thì ném lỗi.
 * `create: false`: DB chưa có schema thì ném lỗi thay vì tạo (production không tự tạo DB rỗng).
 */
export async function migrate(db: Database, opts: { create?: boolean } = {}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATE_LOCK]);
    const { rows } = await tx.query<{ t: string | null }>("SELECT to_regclass('schema_version')::text AS t");
    if (rows[0]!.t === null) {
      if (opts.create === false) throw new Error(NO_SCHEMA_MESSAGE);
      await tx.exec('CREATE TABLE schema_version (version integer PRIMARY KEY, applied_at timestamptz NOT NULL)');
    }
    const max = await tx.query<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_version');
    const current = max.rows[0]!.v ?? 0;
    if (current > MIGRATIONS.length) {
      throw new Error(
        `Cơ sở dữ liệu ở phiên bản mới hơn code (${current} > ${MIGRATIONS.length}); hãy cập nhật code.`,
      );
    }
    for (let version = current + 1; version <= MIGRATIONS.length; version++) {
      await tx.exec(MIGRATIONS[version - 1]!);
      await tx.query('INSERT INTO schema_version (version, applied_at) VALUES ($1, $2)', [version, systemClock.now()]);
    }
  });
}
