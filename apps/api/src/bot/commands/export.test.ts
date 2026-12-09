import { describe, expect, test } from 'vitest';
import type { MonthlyExporter } from '../../shared/ports/reports.js';
import { makeTestDeps, messageOf, vn, type TestDeps } from '../testing/fixtures.js';
import { expectView } from '../testing/views.js';
import { exportMonth, parseMonthArg } from './export.js';

const NOW = vn('2026-12-01', '09:00');

function trackExporter(t: TestDeps, events: string[]) {
  const inner = t.deps.exporter;
  t.deps.exporter = {
    export: (month, now) => {
      events.push(`export:${month.month}/${month.year}`);
      return inner.export(month, now);
    },
  };
  t.deps.rescanLeaves = () => {
    events.push('rescan');
    return Promise.resolve();
  };
}

describe('parseMonthArg', () => {
  test('không tham số: tháng hiện tại theo giờ VN; nhận MM/YYYY; tháng sai thì null', () => {
    expect(parseMonthArg('', vn('2026-12-01', '00:30'))).toEqual({ year: 2026, month: 12 });
    expect(parseMonthArg('11/2026', NOW)).toEqual({ year: 2026, month: 11 });
    expect(parseMonthArg('13/2026', NOW)).toBeNull();
    expect(parseMonthArg('2026-11', NOW)).toBeNull();
  });
});

describe('exportMonth', () => {
  for (const who of ['TNM010', 'TNM001']) {
    test(`/xuatcong: ${who === 'TNM010' ? 'Head' : 'Member'} bị từ chối, exporter không được gọi`, async () => {
      const t = makeTestDeps(NOW);
      const result = await exportMonth(t.deps, t.employee(who), '');
      expect(result).toEqual({ kind: 'message', text: 'Only Admin and CEO can access the Export page.' });
      expect(t.exporter.calls).toEqual([]);
      expect(t.rescans.count).toBe(0);
    });
  }

  test('/xuatcong: CEO xuất được như Admin', async () => {
    const t = makeTestDeps(NOW);
    await exportMonth(t.deps, t.employee('TNM030'), '');
    expect(t.exporter.calls.map((c) => c.month)).toEqual([{ year: 2026, month: 12 }]);
  });

  test('/xuatcong không tham số: tháng hiện tại', async () => {
    const t = makeTestDeps(NOW);
    await exportMonth(t.deps, t.employee('TNM020'), '');
    expect(t.exporter.calls.map((c) => c.month)).toEqual([{ year: 2026, month: 12 }]);
  });

  test('/xuatcong 11/2026', async () => {
    const t = makeTestDeps(NOW);
    await exportMonth(t.deps, t.employee('TNM020'), '11/2026');
    expect(t.exporter.calls.map((c) => c.month)).toEqual([{ year: 2026, month: 11 }]);
  });

  test('/xuatcong 13/2026: báo sai định dạng, không xuất', async () => {
    const t = makeTestDeps(NOW);
    const result = await exportMonth(t.deps, t.employee('TNM020'), '13/2026');
    expect(messageOf(result)).toBe('Month must be in MM/YYYY format, e.g. 11/2026.');
    expect(t.exporter.calls).toEqual([]);
  });

  test('/xuatcong: quét lại nghỉ phép trước khi xuất, rồi trả view exportReady có link', async () => {
    const t = makeTestDeps(NOW);
    const events: string[] = [];
    trackExporter(t, events);
    const result = await exportMonth(t.deps, t.employee('TNM020'), '11/2026');
    expect(events).toEqual(['rescan', 'export:11/2026']);
    expect(expectView(result, 'exportReady')).toEqual({
      kind: 'exportReady',
      month: '11/2026',
      url: 'memory://HR_Exports/BangCong_2026-11.xlsx',
    });
  });

  test('2 lượt /xuatcong cùng tháng chạy lần lượt', async () => {
    const t = makeTestDeps(NOW);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const started: number[] = [];
    let n = 0;
    const slow: MonthlyExporter = {
      export: async () => {
        const id = ++n;
        started.push(id);
        if (id === 1) await gate;
        return { fileName: `f${id}`, url: `u${id}` };
      },
    };
    t.deps.exporter = slow;
    const admin = t.employee('TNM020');
    const first = exportMonth(t.deps, admin, '10/2026');
    const second = exportMonth(t.deps, admin, '10/2026');
    await new Promise((r) => setTimeout(r, 10));
    expect(started).toEqual([1]);
    release();
    await Promise.all([first, second]);
    expect(started).toEqual([1, 2]);
  });

  test('exporter lỗi: trả message lỗi', async () => {
    const t = makeTestDeps(NOW);
    t.deps.exporter = { export: () => Promise.reject(new Error('Graph 500')) };
    const result = await exportMonth(t.deps, t.employee('TNM020'), '11/2026');
    expect(messageOf(result)).toContain('Failed to generate timesheet for 11/2026');
    expect(t.logger.lines.some((l) => l.startsWith('ERROR'))).toBe(true);
  });
});
