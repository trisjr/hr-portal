const TZ = 'Asia/Ho_Chi_Minh';
const DASH = '—';

const parts = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  weekday: 'long',
});

/** Tách một thời điểm ISO theo giờ VN; `null`, rỗng hoặc không đọc được thì `null` (không bao giờ "Invalid Date"). */
function vnParts(iso: string | null | undefined): Record<string, string> | null {
  if (iso === null || iso === undefined) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(parts.formatToParts(date).map((p) => [p.type, p.value]));
}

/** `HH:MM` theo giờ VN; thiếu hoặc sai thì "—". */
export function formatTime(iso: string | null | undefined): string {
  const p = vnParts(iso);
  return p === null ? DASH : `${p.hour}:${p.minute}`;
}

/** Phút trong ngày theo giờ VN (0–1439); thiếu hoặc sai thì `null`. */
export function vnMinutes(iso: string | null | undefined): number | null {
  const p = vnParts(iso);
  return p === null ? null : Number(p.hour) * 60 + Number(p.minute);
}

/** Phút trong ngày của `HH:MM`. */
export function minutesOf(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** `HH:MM:SS` theo giờ VN cho đồng hồ trực tiếp. */
export function formatTimeSeconds(date: Date): string {
  const p = vnParts(date.toISOString());
  return p === null ? DASH : `${p.hour}:${p.minute}:${p.second}`;
}

/** `DD/MM/YYYY` từ ngày công `YYYY-MM-DD`; thiếu hoặc sai thì "—". */
export function formatDate(date: string | null | undefined): string {
  const m = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  return m === null ? DASH : `${m[3]}/${m[2]}/${m[1]}`;
}

/** `Thứ ..., DD/MM/YYYY` từ ngày công `YYYY-MM-DD`; thiếu hoặc sai thì "—". */
export function formatLongDate(date: string | null | undefined): string {
  const m = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (m === null) return DASH;
  const probe = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 5, 0, 0));
  if (Number.isNaN(probe.getTime())) return DASH;
  const weekday = weekdayFormatter.format(probe);
  const capitalized = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capitalized}, ${m[3]}/${m[2]}/${m[1]}`;
}

/** `Mon 04/01` từ ngày công `YYYY-MM-DD`; thiếu hoặc sai thì "—". */
export function formatShortDay(date: string | null | undefined): string {
  const long = formatLongDate(date);
  return long === DASH ? DASH : `${long.slice(0, 3)} ${long.slice(-10, -5)}`;
}

/** `DD/MM/YYYY HH:MM` theo giờ VN; thiếu hoặc sai thì "—". */
export function formatDateTime(iso: string | null | undefined): string {
  const p = vnParts(iso);
  return p === null ? DASH : `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}

/** `DD/MM/YYYY` theo giờ VN từ một thời điểm ISO; thiếu hoặc sai thì "—". */
export function formatDayMonthYear(iso: string | null | undefined): string {
  const p = vnParts(iso);
  return p === null ? DASH : `${p.day}/${p.month}/${p.year}`;
}

/** `DD/MM` theo giờ VN; thiếu hoặc sai thì "—". */
export function formatDayMonth(iso: string | null | undefined): string {
  const p = vnParts(iso);
  return p === null ? DASH : `${p.day}/${p.month}`;
}

/** "1 absent shift", "2 absent shifts": số kèm danh từ tiếng Anh, thêm `s` khi khác 1. */
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Giờ của dòng logwork ngày công `workDate` (#70): `HH:MM`, hoặc `DD/MM HH:MM` khi dòng được thêm vào ngày khác (ghi bù).
 */
export function formatLogworkStamp(workDate: string, addedAt: string): string {
  const p = vnParts(addedAt);
  if (p === null) return DASH;
  const time = `${p.hour}:${p.minute}`;
  return `${p.year}-${p.month}-${p.day}` === workDate ? time : `${p.day}/${p.month} ${time}`;
}

/** Đường dẫn dài hơn mức này thì chỉ giữ đoạn cuối. */
const LINK_PATH_MAX = 20;

/**
 * Nhãn ngắn của một link logwork (#70): link GitHub tới PR, issue, discussion, commit, workflow run hay job thành
 * `PR #n`, `Issue #n`, `Discussion #n`, `Commit abc1234`, `Run #n`, `Job #n`; link khác là host (bỏ `www.`) kèm đường dẫn,
 * đường dẫn dài thì rút còn `host/…/đoạn-cuối`. Không đọc được thì giữ nguyên.
 */
export function linkLabel(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const host = u.hostname.replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '');
  if (host === 'github.com') {
    for (const [re, label] of GITHUB_LABELS) {
      const m = re.exec(path);
      if (m !== null) return label(m);
    }
  }
  if (path.length <= LINK_PATH_MAX) return host + path;
  return `${host}/…/${path.split('/').pop()}`;
}

/** Đường dẫn GitHub trong một repo (`/owner/repo/...`) và nhãn ngắn tương ứng, khớp mẫu đầu tiên. */
const GITHUB_LABELS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^\/[^/]+\/[^/]+\/pull\/(\d+)(\/|$)/, (m) => `PR #${m[1]}`],
  [/^\/[^/]+\/[^/]+\/issues\/(\d+)(\/|$)/, (m) => `Issue #${m[1]}`],
  [/^\/[^/]+\/[^/]+\/discussions\/(\d+)(\/|$)/, (m) => `Discussion #${m[1]}`],
  [/^\/[^/]+\/[^/]+\/commit\/([0-9a-f]{7,40})(\/|$)/i, (m) => `Commit ${m[1]!.slice(0, 7)}`],
  [/^\/[^/]+\/[^/]+\/actions\/runs\/\d+\/job\/(\d+)(\/|$)/, (m) => `Job #${m[1]}`],
  [/^\/[^/]+\/[^/]+\/actions\/runs\/(\d+)(\/|$)/, (m) => `Run #${m[1]}`],
];

/** Ngày hiện tại theo giờ VN, `YYYY-MM-DD`. */
export function todayVn(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** Tuần ISO `YYYY-Www` chứa ngày `date` (`YYYY-MM-DD`): năm và số tuần lấy theo Thứ 5 cùng tuần. */
export function isoWeekOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Chữ viết tắt 1-2 ký tự cho Avatar nhân viên. */
export function initialsOf(name: string): string {
  const cleaned = name.trim();
  if (cleaned === '') return 'HR';
  if (cleaned.includes('@')) {
    const local = cleaned.split('@')[0] ?? cleaned;
    return local.slice(0, 2).toUpperCase();
  }
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ''}${words[words.length - 1]![0] ?? ''}`.toUpperCase();
}
