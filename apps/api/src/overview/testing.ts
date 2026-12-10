// Chỉ test dùng: hệ thống trên bộ nhớ điều khiển qua HTTP như site, cho các test của trang Overview.
import type { ActionResultDto, OverviewDto, ReportDto } from '@hr-portal/contract';
import { expect } from 'vitest';
import { createApi } from '../api/app.js';
import { FIXTURE_EMPLOYEES, OWNER_EMAIL, vn } from '../bot/testing/fixtures.js';
import { punch } from '../jobs/testing/day.js';
import { createHarness } from '../jobs/testing/harness.js';
import type { ShiftName } from '../shared/model/attendance.js';
import { parseLocalDate } from '../shared/time.js';
import { sessionCookie, TEST_ORIGIN } from '../site/testing.js';

/** Ngày test mặc định, Thứ 2; cũng là `GoLiveDate` mặc định nên các ngày trước không có ca vắng hay ca thiếu mốc. */
export const DAY = '2026-12-07';
export const MEMBER = 'tnm001@tenomad.test';
export const HEAD = 'tnm010@tenomad.test';
export const ADMIN = 'tnm020@tenomad.test';
export const CEO = 'tnm030@tenomad.test';
export const OWNER = OWNER_EMAIL;

export interface OverviewSetupOptions {
  /** Ngày của đồng hồ, mặc định `DAY`. */
  date?: string;
  goLiveDate?: string;
  employees?: typeof FIXTURE_EMPLOYEES;
}

/**
 * Đồng hồ giả đặt ở `time` của `date`. `at` nhảy đồng hồ tới một giờ rồi chạy các job tới hạn (không tua từng nhịp),
 * nên ca vắng 08:30 và 14:00 được tạo như thật.
 */
export function overviewSetup(time: string, o: OverviewSetupOptions = {}) {
  const date = o.date ?? DAY;
  const h = createHarness({
    now: vn(date, time),
    goLiveDate: parseLocalDate(o.goLiveDate ?? DAY),
    employees: o.employees ?? FIXTURE_EMPLOYEES,
    ownerEmail: OWNER_EMAIL,
  });
  const app = createApi(h.siteDeps);
  const headers = async (upn: string) => ({
    Origin: TEST_ORIGIN,
    'Content-Type': 'application/json',
    Cookie: await sessionCookie(h.siteDeps, upn),
  });
  const get = async (path: string, upn: string) => app.request(path, { headers: await headers(upn) });
  const overview = async (upn = ADMIN): Promise<OverviewDto> => {
    const res = await get('/api/overview', upn);
    expect(res.status).toBe(200);
    return (await res.json()) as OverviewDto;
  };
  const report = async (upn = ADMIN): Promise<ReportDto> => {
    const res = await get(`/api/reports/ngay/${date}`, upn);
    expect(res.status).toBe(200);
    return (await res.json()) as ReportDto;
  };
  const at = async (t: string) => {
    h.clock.set(vn(date, t));
    await h.jobs.tick();
  };
  const punchAt = async (t: string, personnelId: string, card: 'CHECK_IN' | 'CHECK_OUT', shift: ShiftName) => {
    h.clock.set(vn(date, t));
    await punch(h, personnelId, card, shift);
  };
  const act = async (upn: string, body: Record<string, string>) =>
    (await (await app.request('/api/actions', { method: 'POST', headers: await headers(upn), body: JSON.stringify(body) })).json()) as ActionResultDto;
  /** Mã ca vắng hôm nay của `personnelId` ở ca `shift`. */
  const absentId = async (personnelId: string, shift: ShiftName) => {
    const d = parseLocalDate(date);
    const r = (await h.repos.requests.listInRange(d, d)).find(
      (q) => q.type === 'ABSENT_SHIFT' && q.personnelId === personnelId && q.shift === shift,
    );
    if (!r) throw new Error(`không có ca vắng ${personnelId} ${shift}`);
    return r.requestId;
  };
  /** Admin quyết ca vắng của `personnelId` qua site. */
  const decideAbsence = async (personnelId: string, shift: ShiftName, decision: 'P' | 'KL' | 'Ro' | 'pending', fullDay = false) => {
    const requestId = await absentId(personnelId, shift);
    const version = String((await h.repos.requests.get(requestId))!.version);
    const res = await act(ADMIN, { verb: 'decideAbsence', requestId, decision, fullDay: String(fullDay), ruleBreach: 'false', version });
    expect(res.kind).toBe('view');
  };
  return { h, app, get, overview, report, at, punchAt, act, absentId, decideAbsence };
}

export type OverviewSetup = ReturnType<typeof overviewSetup>;
