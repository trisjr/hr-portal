// Mã hóa giá trị model sang cột `jsonb` và ngược lại.

const MAX_INTEGER = 2_147_483_647;

/**
 * Id dạng chuỗi của model (`lineId`, id dự án) thành cột `id` (integer). Chuỗi không phải số hoặc vượt integer
 * thì `null`: không khớp dòng nào, không gửi xuống DB.
 */
export function integerIdOf(id: string): number | null {
  if (!/^\d{1,10}$/.test(id)) return null;
  const n = Number(id);
  return n <= MAX_INTEGER ? n : null;
}

/** Id Unit cho cột `unit_id`: id không phải số thì lỗi, để không ghi nhầm thành người không có Unit. */
export function unitIdColumn(unit: { id: string } | null): number | null {
  if (unit === null) return null;
  const id = integerIdOf(unit.id);
  if (id === null) throw new Error(`Unit id không hợp lệ: ${unit.id}`);
  return id;
}

/** `Date` lồng trong giá trị được ghi thành `{"$date": iso}` để `decodeJson` khôi phục. */
export function encodeJson(v: unknown): string {
  return JSON.stringify(v, function (this: Record<string, unknown>, key: string, value: unknown) {
    const raw = this[key];
    return raw instanceof Date ? { $date: raw.toISOString() } : value;
  });
}

/** Nhận giá trị `jsonb` driver đã parse, khôi phục các `{"$date": iso}` thành `Date`. */
export function decodeJson<T>(v: unknown): T {
  return revive(v) as T;
}

function revive(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revive);
  if (v === null || typeof v !== 'object') return v;
  const entries = Object.entries(v);
  if (entries.length === 1 && entries[0]![0] === '$date' && typeof entries[0]![1] === 'string') {
    return new Date(entries[0]![1]);
  }
  return Object.fromEntries(entries.map(([k, x]) => [k, revive(x)]));
}
