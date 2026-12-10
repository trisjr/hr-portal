import type { ReportDocument } from '../../shared/ports/reports.js';
import type { LocalDate } from '../../shared/time.js';
import { buildFacts } from '../facts.js';
import { formatDate } from '../../shared/format.js';
import { formatPercent } from '../format.js';
import type { ReportInput } from '../input.js';
import { LABELS } from '../labels.js';
import { absenceRate, attendanceRate, onTimeRate, type RateValue } from '../metrics/rates.js';
import { violationsOf } from '../metrics/violations.js';

const L = LABELS.ceoDaily;

export interface CeoDailyData {
  date: LocalDate;
  attendance: RateValue & { openShifts: number };
  onTime: RateValue;
  absence: { shifts: number; people: number };
  exceptions: number;
}

/** Chỉ tỷ lệ toàn công ty, không có tên nhân viên (issue #39). */
export function ceoDailyData(input: ReportInput, date: LocalDate): CeoDailyData {
  const { dataset, ctx, rules, shifts } = input;
  const facts = buildFacts({ dataset, dates: [date], ctx, rules, shifts }).filter((f) => f.eligible);
  const absence = absenceRate(facts);
  const absentPeople = new Set(
    facts
      .filter((f) =>
        f.shifts.some(
          (s) =>
            s.cell !== '—' &&
            (s.status === 'P' ||
              s.status === 'KL' ||
              s.status === 'Ô' ||
              s.status === 'Ro'),
        ),
      )
      .map((f) => f.personnelId),
  );

  return {
    date,
    attendance: attendanceRate(facts),
    onTime: onTimeRate(facts),
    absence: { shifts: absence.numerator, people: absentPeople.size },
    exceptions: violationsOf(facts).length,
  };
}

export function renderCeoDaily(data: CeoDailyData): ReportDocument {
  const M = L.metric;
  return {
    title: L.title(formatDate(data.date)),
    sections: [
      {
        kind: 'metrics',
        heading: L.headings.kpi,
        items: [
          {
            label: M.attendance,
            value: LABELS.common.attendanceDetail(
              formatPercent(data.attendance.value),
              data.attendance,
              data.attendance.openShifts,
            ),
          },
          { label: M.onTime, value: LABELS.common.rateDetail(data.onTime, formatPercent(data.onTime.value)) },
          { label: M.absence, value: L.absenceDetail(data.absence.shifts, data.absence.people) },
          { label: M.exceptions, value: String(data.exceptions) },
        ],
      },
    ],
  };
}
