// Ghi dữ liệu nền (Ngày lễ, Ngày làm thay) qua service rồi tự làm mới cache và tự quyết khi nào tính lại công (#255).
//
// Ghi vào DB được là thành công: lỗi làm mới cache, quét lại hay tính lại công sau đó chỉ ghi log, không ném. Vòng làm
// mới 5 phút sẽ sửa sau; còn báo lỗi thì Admin thử lại sẽ bị trùng (thêm) hoặc nhận 404 (đổi tên, xóa) dù dữ liệu đã lưu.
import type { Holiday, SwapWorkday } from '../shared/model/leave.js';
import type { CalendarClash, HolidayWriter, SwapWorkdayWriter } from '../shared/ports/repos.js';
import type { LocalDate } from '../shared/time.js';
import { refreshRecords, type RefreshContext } from './refresh.js';
import { openRange } from './schedule.js';
import type { JobContext } from './types.js';

export type ReferenceDataDeps = RefreshContext &
  Pick<JobContext, 'clock' | 'rescanLeaves' | 'refreshCache'> & {
    holidayWriter: HolidayWriter;
    swapWorkdayWriter: SwapWorkdayWriter;
  };

/** Mọi lượt ghi dữ liệu nền từ site. Kiểu trả về giữ nguyên của writer gốc; ghi bị từ chối thì không làm mới gì. */
export interface ReferenceDataWriter {
  /** Như `HolidayWriter.addDates`; ghi xong quét lại và tính lại công các ngày vừa thêm. */
  addHolidays(dates: LocalDate[], name: string): Promise<{ added: Holiday[] } | CalendarClash>;
  /** Như `HolidayWriter.renameDates`; ghi xong chỉ làm mới cache, không tính lại công. */
  renameHolidays(dates: LocalDate[], name: string): Promise<{ renamed: Holiday[] } | { missing: LocalDate[] }>;
  /** Như `HolidayWriter.deleteDates`; ghi xong quét lại và tính lại công các ngày vừa xóa. */
  deleteHolidays(dates: LocalDate[]): Promise<{ deleted: LocalDate[] } | { missing: LocalDate[] }>;
  /** Như `SwapWorkdayWriter.addDate`; ghi xong quét lại và tính lại công ngày đó. */
  addSwapWorkday(date: LocalDate, name: string): Promise<{ added: SwapWorkday } | CalendarClash>;
  /** Như `SwapWorkdayWriter.renameDate`; ghi xong chỉ làm mới cache, không tính lại công. */
  renameSwapWorkday(date: LocalDate, name: string): Promise<SwapWorkday | null>;
  /** Như `SwapWorkdayWriter.deleteDate`; ghi xong quét lại và tính lại công ngày đó. */
  deleteSwapWorkday(date: LocalDate): Promise<boolean>;
}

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

  /** Chỉ làm mới cache (đổi tên không đổi công); lỗi chỉ ghi log. */
  const refresh = async (dates: LocalDate[], what: string) => {
    try {
      await deps.refreshCache();
    } catch (e) {
      deps.logger.error(`Làm mới cache sau khi ${what} lỗi`, { dates, error: String(e) });
    }
  };

  return {
    async addHolidays(dates, name) {
      const result = await deps.holidayWriter.addDates(dates, name);
      if ('clash' in result) return result;
      await recompute(result.added.map((h) => h.date), 'thêm Ngày lễ');
      return result;
    },
    async renameHolidays(dates, name) {
      const result = await deps.holidayWriter.renameDates(dates, name);
      if ('missing' in result) return result;
      await refresh(result.renamed.map((h) => h.date), 'đổi tên Ngày lễ');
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
      if (renamed !== null) await refresh([date], 'đổi tên Ngày làm thay');
      return renamed;
    },
    async deleteSwapWorkday(date) {
      const deleted = await deps.swapWorkdayWriter.deleteDate(date);
      if (deleted) await recompute([date], 'xóa Ngày làm thay');
      return deleted;
    },
  };
}
