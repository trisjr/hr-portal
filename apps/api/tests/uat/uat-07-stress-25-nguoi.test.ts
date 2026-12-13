/**
 * UAT #7. Spec gốc mục III: "25 nhân sự bấm đồng thời (Stress Test) → 100% bản ghi lưu thành công vào SharePoint List,
 * không lỗi ghi đồng thời (Concurrency)."
 * Design: mục 2 ("mất lượt bấm khi nhiều người bấm cùng lúc" là thất bại dù code vẫn chạy), mục 5 (hàng đợi theo
 * RecordID, Title unique, ETag, thử lại 412/429; hàm biến đổi đặt giá trị tuyệt đối; log điều chỉnh ghi sau mutate),
 * mục 16 (UAT #7 ↔ mục 5).
 * Spec khác design: không. Ngoài 25 người bấm cùng lúc, roadmap P2 thêm "25 lượt cùng lúc vào cùng 1 bản ghi"; định nghĩa
 * "lượt" và thước đo ở tests/uat/README.md. Lõi stress (`scripts/stress/stress.ts`) gọi thẳng handler `routeAction`,
 * ở đây trên Postgres (PGlite); `pnpm stress` chạy cùng lõi trên một PGlite trong bộ nhớ.
 */
import { describe, expect, it } from 'vitest';
import { formatReport, runStress, STRESS_IDS } from '../../scripts/stress/stress.js';
import { FAKE_WORK_DATE, pgStressWorld } from '../../scripts/stress/testing.js';
import { vn } from '../../src/bot/testing/fixtures.js';
import type { ExportReader } from '../../src/shared/ports/export-store.js';
import type { ReportBuilder, ReportDatasetLoader } from '../../src/shared/ports/reports.js';
import { createApi } from '../../src/api/app.js';
import { createReferenceData, type ReferenceDataDeps } from '../../src/jobs/reference-data.js';
import { createEventHub } from '../../src/realtime/hub.js';
import type { SiteDeps } from '../../src/site/deps.js';
import { sessionCookie } from '../../src/site/testing.js';

describe('UAT #7: 25 người bấm đồng thời, store Postgres', () => {
  it('25 bản ghi mới đủ In sáng; 25 lượt vào 1 bản ghi đủ mốc, đủ 24 dòng log; 0 reject, 0 notice', async () => {
    const { instances } = await pgStressWorld();

    const r = await runStress(instances, FAKE_WORK_DATE);

    expect(r.ok, formatReport(r)).toBe(true);
    expect(r.crowd).toMatchObject({ turns: 25, rejected: [], notices: [], problems: [], logLines: { actual: 0, expected: 0 } });
    expect(r.sameRecord).toMatchObject({ turns: 25, rejected: [], notices: [], problems: [], logLines: { actual: 24, expected: 24 } });
    expect(await instances[0]!.attendance.listInRange(FAKE_WORK_DATE, FAKE_WORK_DATE)).toHaveLength(25);
  });

  it('25 POST /api/actions punch confirm song song qua createApi: đúng 25 bản ghi, không lượt nào lỗi', async () => {
    const { instances, lines, clock, repos } = await pgStressWorld();
    clock.set(vn(FAKE_WORK_DATE, '08:00'));
    // Chỉ route chấm công được gọi, nên bộ dựng báo cáo không bị dùng tới.
    const deps: SiteDeps = {
      ...instances[0]!,
      reports: {} as ReportBuilder,
      loader: {} as ReportDatasetLoader,
      exportReader: {} as ExportReader,
      units: {} as SiteDeps['units'],
      referenceData: createReferenceData({
        ...instances[0]!,
        hrWriter: {} as ReferenceDataDeps['hrWriter'],
        units: {} as ReferenceDataDeps['units'],
        holidayWriter: repos.holidays,
        swapWorkdayWriter: repos.swapWorkdays,
        refreshCache: () => Promise.resolve(),
      }),
      employeeRepo: {} as SiteDeps['employeeRepo'],
      clickUp: null,
      clickUpArchives: {} as SiteDeps['clickUpArchives'],
      logworkDrafts: {} as SiteDeps['logworkDrafts'],
      events: createEventHub(),
    };
    const app = createApi(deps);
    const origin = new URL(deps.config.site.baseUrl).origin;

    const responses = await Promise.all(
      STRESS_IDS.map(async (personnelId) => {
        const cookie = await sessionCookie(deps, `${personnelId.toLowerCase()}@stress.invalid`);
        const res = await app.request('/api/actions', {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            verb: 'punch',
            personnelId,
            workDate: FAKE_WORK_DATE,
            card: 'CHECK_IN',
            shift: 'MORNING',
            choice: 'confirm',
          }),
        });
        return { status: res.status, text: await res.text() };
      }),
    );

    expect(responses.map((r) => r.status)).toEqual(Array(25).fill(200));
    expect(responses.filter((r) => r.text.includes('Bot gặp lỗi') || r.text.includes('Chưa nhận ra bạn'))).toEqual([]);
    // Mỗi người nhận thẻ Check-in sáng ở trạng thái đã ghi.
    expect(responses.filter((r) => !r.text.includes('"kind":"checkIn"') || !r.text.includes('"kind":"done"'))).toEqual([]);
    expect(lines.filter((l) => l.startsWith('ERROR'))).toEqual([]);
    const stored = await deps.attendance.listInRange(FAKE_WORK_DATE, FAKE_WORK_DATE);
    expect(stored.map((r) => r.personnelId).sort()).toEqual([...STRESS_IDS].sort());
    expect(stored.every((r) => r.inMorning?.getTime() === vn(FAKE_WORK_DATE, '08:00').getTime())).toBe(true);
  });
});
