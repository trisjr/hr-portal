import type { DayFact } from '../facts.js';
import { makeFact } from './fixtures.js';
import { unitOf } from '../../shared/testing/fixtures.js';

/**
 * `n` fact của một Unit, mỗi fact chỉ có ca sáng tính vào tỷ lệ (ca chiều đang mở nên bị loại):
 * Attendance Rate = `attended / n`, On-time Rate = `onTime / n`.
 */
export function rateFacts(unit: string | null, n: number, attended: number, onTime: number, prefix = unit ?? 'none'): DayFact[] {
  return Array.from({ length: n }, (_, i) =>
    makeFact({
      personnelId: `${prefix}-${i}`,
      fullName: `${prefix} ${i}`,
      unit: unit === null ? null : unitOf(unit),
      shifts: [
        {
          status: i < attended ? 'ON_TIME' : 'Ro',
          cell: i < attended ? 'X' : 'Ro',
          hasIn: true,
          lateMinutes: i < onTime ? 0 : 20,
        },
        { status: null, cell: null, hasIn: false, hasOut: false },
      ],
    }),
  );
}
