// Lõi ghi logwork (#161): mọi luật ghi dòng logwork nằm ở `writeLogwork`, trang site và công cụ MCP cùng gọi.
import { describe, expect, test } from 'vitest';
import { FIXTURE_EMPLOYEES, vn } from '../testing/fixtures.js';
import { createHarness } from '../../jobs/testing/harness.js';
import { parseLocalDate } from '../../shared/time.js';
import { writeLogwork } from './logwork.js';

/** Thứ 2. */
const DAY = '2026-12-07';
const D = parseLocalDate(DAY);

async function setup() {
  const h = createHarness({ now: vn(DAY, '17:40'), employees: FIXTURE_EMPLOYEES });
  await h.repos.logworkCategories.add('HR Portal');
  const person = (id: string) => h.people.find((p) => p.personnelId === id)!;
  const write = (id: string, w: Parameters<typeof writeLogwork>[2]) => writeLogwork(h.botDeps, person(id), w);
  return { h, write };
}

const LINE = { category: 'HR Portal', content: 'Viết API logwork', links: [] as string[] };

describe('writeLogwork', () => {
  test('thêm, sửa: trả dòng vừa ghi kèm lineId và các dòng của ngày', async () => {
    const { h, write } = await setup();
    const first = await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE });
    const stored = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(first).toEqual({ ok: true, line: stored[0], lines: stored });
    expect(stored[0]).toMatchObject({ ...LINE, workDate: D, addedAt: vn(DAY, '17:40') });

    h.clock.set(vn(DAY, '17:45'));
    const second = await write('TNM001', { verb: 'addLogwork', workDate: D, ...LINE, content: 'Họp' });
    const both = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(second).toEqual({ ok: true, line: both[1], lines: both });
    const edited = await write('TNM001', {
      verb: 'editLogwork',
      workDate: D,
      lineId: stored[0]!.lineId,
      ...LINE,
      content: 'Xong API',
      links: ['https://example.com/pr/1'],
    });
    const after = await h.repos.logworkEntries.listDay('TNM001', D);
    expect(after.map((e) => e.content)).toEqual(['Xong API', 'Họp']);
    expect(edited).toEqual({ ok: true, line: after[0], lines: after });
  });
});
