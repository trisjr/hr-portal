// Ghi dữ liệu nền (Nhân viên, Ngày lễ, Ngày làm thay, tên Unit) qua service rồi tự làm mới cache và tự quyết khi nào tính lại công (#255).
//
// Ghi vào DB được là thành công: lỗi làm mới cache, quét lại hay tính lại công sau đó chỉ ghi log, không ném. Vòng làm
// mới 5 phút sẽ sửa sau; còn báo lỗi thì Admin thử lại sẽ bị trùng (thêm) hoặc nhận 404 (đổi tên, xóa) dù dữ liệu đã lưu.
import type { Employee } from '../shared/model/employee.js';
import type { HrDataWriter } from '../shared/ports/hr-writer.js';
import type { ReferenceDataWriter } from '../shared/ports/reference-data.js';
import type { HolidayWriter, SwapWorkdayWriter } from '../shared/ports/repos.js';
import type { LocalDate } from '../shared/time.js';
import { refreshRecords, type RefreshContext } from './refresh.js';
import { openRange } from './schedule.js';
import type { JobContext } from './types.js';

export type ReferenceDataDeps = RefreshContext &
  Pick<JobContext, 'clock' | 'rescanLeaves' | 'refreshCache' | 'units'> & {
    hrWriter: Pick<HrDataWriter, 'upsertEmployee'>;
    holidayWriter: HolidayWriter;
    swapWorkdayWriter: SwapWorkdayWriter;
  };

/**
 * Lượt quét chỉ tính lại từ đầu khoảng còn mở; tháng trước đã chốt thì ngày của tháng đó (vẫn sửa được) nằm ngoài. Tính
 * lại riêng các ngày đó, chỉ chính ngày bị đổi: quy tắc ngày chỉ xét Ngày lễ của chính ngày (R31).
 */
async function recomputeClosedDays(deps: ReferenceDataDeps, dates: LocalDate[]): Promise<void> {
  const now = deps.clock.now();
  const openFrom = openRange(now, deps.config.goLiveDate).from;
  const closed = dates.filter((d) => d < openFrom).sort();
  if (closed.length === 0) return;
  const set = new Set(closed);
  await refreshRecords(deps, { from: closed[0]!, to: closed.at(-1)!, only: (_, d) => set.has(d) }, now);
}

export function createReferenceData(deps: ReferenceDataDeps): ReferenceDataWriter {
  /** Quét lại (lượt quét tự làm mới cache trước) rồi tính lại các ngày đã chốt bị đổi; lỗi chỉ ghi log. */
  const recompute = async (dates: LocalDate[], what: string) => {
    try {
      await deps.rescanLeaves();
      await recomputeClosedDays(deps, dates);
    } catch (e) {
      deps.logger.error(`Tính lại công sau khi ${what} lỗi`, { dates, error: String(e) });
    }
  };

  /** Chỉ làm mới cache (đổi tên, ghi Nhân viên không đổi công); lỗi chỉ ghi log kèm `written` (thứ vừa ghi). */
  const refresh = async (written: Record<string, unknown>, what: string) => {
    try {
      await deps.refreshCache();
    } catch (e) {
      deps.logger.error(`Làm mới cache sau khi ${what} lỗi`, { ...written, error: String(e) });
    }
  };

  return {
    async saveEmployee(row) {
      const saved = await deps.hrWriter.upsertEmployee(row);
      await refresh({ personnelIds: [saved.personnelId] }, 'lưu Nhân viên');
      return saved;
    },
    async saveEmployees(rows) {
      const saved: Employee[] = [];
      try {
        for (const row of rows) saved.push(await deps.hrWriter.upsertEmployee(row));
      } finally {
        if (saved.length > 0) await refresh({ personnelIds: saved.map((e) => e.personnelId) }, 'lưu Nhân viên');
      }
    },
    async renameUnit(id, name) {
      const result = await deps.units.rename(id, name);
      if (result === 'not-found' || result === 'duplicate') return result;
      await refresh({ unitId: id }, 'đổi tên Unit');
      return result;
    },
    async addHolidays(dates, name) {
      const result = await deps.holidayWriter.addDates(dates, name);
      if ('clash' in result) return result;
      await recompute(result.added.map((h) => h.date), 'thêm Ngày lễ');
      return result;
    },
    async renameHolidays(dates, name) {
      const result = await deps.holidayWriter.renameDates(dates, name);
      if ('missing' in result) return result;
      await refresh({ dates: result.renamed.map((h) => h.date) }, 'đổi tên Ngày lễ');
      return result;
    },
    async deleteHolidays(dates) {
      const result = await deps.holidayWriter.deleteDates(dates);
      if ('missing' in result) return result;
      await recompute(result.deleted, 'xóa Ngày lễ');
      return result;
    },
    async addSwapWorkday(date, name) {
      const result = await deps.swapWorkdayWriter.addDate(date, name);
      if ('clash' in result) return result;
      await recompute([date], 'thêm Ngày làm thay');
      return result;
    },
    async renameSwapWorkday(date, name) {
      const renamed = await deps.swapWorkdayWriter.renameDate(date, name);
      if (renamed !== null) await refresh({ dates: [date] }, 'đổi tên Ngày làm thay');
      return renamed;
    },
    async deleteSwapWorkday(date) {
      const deleted = await deps.swapWorkdayWriter.deleteDate(date);
      if (deleted) await recompute([date], 'xóa Ngày làm thay');
      return deleted;
    },
  };
}
