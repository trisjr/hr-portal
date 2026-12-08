// Gọi flow Power Automate `HR Portal - Timesheet` để ghi một lô dòng Bảng giờ vào List `HR_Timesheet` (ADR 0008).
import { masker } from '../shared/masker.js';
import {
  TIMESHEET_BATCH_TIMEOUT_MS,
  type TimesheetPort,
  type TimesheetRow,
  type TimesheetWriteResult,
} from '../shared/ports/timesheet.js';

const ERROR_BODY_CHARS = 200;

/**
 * Chỉ 200 là mọi dòng đã ghi; 401 (sai secret), mã khác, quá hạn hay lỗi mạng đều là cả lô lỗi. Không ném lỗi;
 * `error` đã che URL và secret.
 */
export function createTimesheetFlowClient(o: {
  url: string;
  secret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}): TimesheetPort {
  const doFetch = o.fetch ?? fetch;
  const timeoutMs = o.timeoutMs ?? TIMESHEET_BATCH_TIMEOUT_MS;
  const mask = masker([o.url, o.secret]);
  const failure = (error: string): TimesheetWriteResult => ({ ok: false, error: mask(error) });

  return {
    async writeRows(rows: TimesheetRow[]) {
      let res: Response;
      try {
        res = await doFetch(o.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-HR-Secret': o.secret },
          body: JSON.stringify({ rows }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'TimeoutError') return failure(`Flow Bảng giờ không trả lời sau ${timeoutMs} ms`);
        return failure(`Lỗi gọi flow Bảng giờ: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (res.status === 200) return { ok: true };
      const body = await res.text().catch(() => '');
      return failure(`Flow Bảng giờ trả ${res.status} ${mask(body).slice(0, ERROR_BODY_CHARS)}`.trim());
    },
  };
}
