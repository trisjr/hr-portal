import { describe, expect, test } from 'vitest';
import type { LogworkEntry } from '../shared/model/logwork.js';
import { parseLocalDate } from '../shared/time.js';
import { formatClickUpArchive } from './archive-format.js';

const d = parseLocalDate;

const line = (workDate: string, addedAt: string, content: string, links: string[] = []): LogworkEntry => ({
  lineId: `${workDate}-${addedAt}`,
  personnelId: 'TNM001',
  workDate: d(workDate),
  addedAt: new Date(addedAt),
  category: 'MS',
  content,
  links,
  detail: null,
});

describe('formatClickUpArchive', () => {
  test('tên task và markdown: mỗi ngày làm việc một mục, dòng theo giờ thêm, link thụt vào, dòng ghi bù có ngày', () => {
    const archive = formatClickUpArchive({
      displayName: 'TrisJr',
      category: 'MS',
      week: { year: 2026, week: 48 },
      days: [d('2026-11-23'), d('2026-11-24')],
      entries: [
        line('2026-11-23', '2026-11-24T02:10:00Z', 'Sprint meeting'),
        line('2026-11-23', '2026-11-23T01:26:00Z', 'AI Content — Split gemini.service into gateway, flows and prompt builders', [
          'https://github.com/tenomad-company/tnm-marketing-studio/pull/1180',
          'https://example.com/doc',
        ]),
      ],
    });
    expect(archive.name).toBe('MS - TrisJr - 2026-W48 - Logwork');
    expect(archive.markdownDescription).toBe(
      [
        '# Logwork 2026-W48 — TrisJr — MS',
        '',
        '### Monday (2026-11-23)',
        '',
        '- [08:26] AI Content — Split gemini.service into gateway, flows and prompt builders',
        '  - https://github.com/tenomad-company/tnm-marketing-studio/pull/1180',
        '  - https://example.com/doc',
        '- [24/11 09:10] Sprint meeting',
        '',
        '### Tuesday (2026-11-24)',
        '',
      ].join('\n'),
    );
  });

  test('Chi tiết dòng logwork không vào bản lưu: dòng có Chi tiết nhiều dòng cho đúng bản lưu như khi không có', () => {
    const input = {
      displayName: 'TrisJr',
      category: 'MS',
      week: { year: 2026, week: 48 },
      days: [d('2026-11-23')],
      entries: [line('2026-11-23', '2026-11-23T01:26:00Z', 'Split gemini.service', ['https://example.com/pr/1'])],
    };
    const withDetail = {
      ...input,
      entries: input.entries.map((e) => ({ ...e, detail: 'Bước 1: tách gateway\nBước 2: tách prompt builder\n\n- Vướng: test cũ' })),
    };
    expect(formatClickUpArchive(withDetail)).toEqual(formatClickUpArchive(input));
    expect(formatClickUpArchive(withDetail).markdownDescription).not.toContain('Bước');
  });

  test('số tuần có hai chữ số; ngày có dòng mà không phải ngày làm việc vẫn có mục, xếp theo ngày', () => {
    const archive = formatClickUpArchive({
      displayName: 'Nguyễn Văn A',
      category: 'Internal',
      week: { year: 2027, week: 5 },
      days: [d('2027-02-01')],
      entries: [{ ...line('2027-02-06', '2027-02-06T03:00:00Z', 'Hotfix'), category: 'Internal' }],
    });
    expect(archive.name).toBe('Internal - Nguyễn Văn A - 2027-W05 - Logwork');
    expect(archive.markdownDescription).toBe(
      [
        '# Logwork 2027-W05 — Nguyễn Văn A — Internal',
        '',
        '### Monday (2027-02-01)',
        '',
        '### Saturday (2027-02-06)',
        '',
        '- [10:00] Hotfix',
        '',
      ].join('\n'),
    );
  });
});
