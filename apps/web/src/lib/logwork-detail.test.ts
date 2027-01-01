import { expect, test } from 'vitest';
import { parseDetail } from './logwork-detail';

test('Chi tiết kiểu báo cáo: mỗi nhãn đầu dòng mở một mục, gạch đầu dòng gom thành danh sách, nhãn trong ý giữ dấu ":"', () => {
  const detail = [
    'Goal: Let people write a long detail.',
    'Shared by site and MCP.',
    'Changes:',
    '- Data: nullable detail column; old rows stay NULL.',
    '- Rules (apps/api/src/bot/handlers/logwork.ts): trim, empty means null.',
    '* Not changed: ClickUp archive.',
    'Result: pnpm test green.',
  ].join('\n');
  expect(parseDetail(detail)).toEqual([
    {
      label: 'Goal',
      blocks: [
        { kind: 'line', text: 'Let people write a long detail.', gapBefore: false },
        { kind: 'line', text: 'Shared by site and MCP.', gapBefore: false },
      ],
    },
    {
      label: 'Changes',
      blocks: [
        {
          kind: 'list',
          ordered: false,
          gapBefore: false,
          items: [
            { lead: 'Data:', text: 'nullable detail column; old rows stay NULL.', marker: null, nested: false },
            { lead: 'Rules (apps/api/src/bot/handlers/logwork.ts):', text: 'trim, empty means null.', marker: null, nested: false },
            { lead: 'Not changed:', text: 'ClickUp archive.', marker: null, nested: false },
          ],
        },
      ],
    },
    { label: 'Result', blocks: [{ kind: 'line', text: 'pnpm test green.', gapBefore: false }] },
  ]);
});

test('dòng trống ngăn đoạn trong mục (nhiều dòng trống như một), không tính ở hai đầu, trước nhãn hay ngay sau nhãn; \\r\\n như \\n', () => {
  expect(parseDetail('\r\nMở đầu\r\n\r\n\r\nĐoạn hai\r\n\r\nVướng:\r\n\r\n- test cũ\r\n\r\nChờ review\n\n')).toEqual([
    {
      label: null,
      blocks: [
        { kind: 'line', text: 'Mở đầu', gapBefore: false },
        { kind: 'line', text: 'Đoạn hai', gapBefore: true },
      ],
    },
    {
      label: 'Vướng',
      blocks: [
        { kind: 'list', ordered: false, gapBefore: false, items: [{ lead: null, text: 'test cũ', marker: null, nested: false }] },
        { kind: 'line', text: 'Chờ review', gapBefore: true },
      ],
    },
  ]);
});

test.each([
  ['https://github.com/trisjr/hr-portal/pull/295'],
  ['10:30 họp với HR'],
  ['Goal:không có khoảng trắng'],
  ['Hôm nay em đã làm các việc sau:'],
  ['-5 điểm vẫn là chữ thường'],
  ['**Đậm** kiểu markdown giữ nguyên'],
])('không phải nhãn hay ý: %s', (line) => {
  expect(parseDetail(line)).toEqual([{ label: null, blocks: [{ kind: 'line', text: line, gapBefore: false }] }]);
});

test('ý đánh số giữ số như đã gõ, tách khỏi gạch đầu dòng; ý thụt lề là ý con; dòng thụt lề sau ý là phần tiếp', () => {
  const detail = ['1. Dựng route', '2) Viết test', '  - case rỗng', '    và case quá dài', '- Chạy CI', '', '- Sau dòng trống'].join('\n');
  expect(parseDetail(detail)).toEqual([
    {
      label: null,
      blocks: [
        {
          kind: 'list',
          ordered: true,
          gapBefore: false,
          items: [
            { lead: null, text: 'Dựng route', marker: '1.', nested: false },
            { lead: null, text: 'Viết test', marker: '2)', nested: false },
          ],
        },
        {
          kind: 'list',
          ordered: false,
          gapBefore: false,
          items: [
            { lead: null, text: 'case rỗng\nvà case quá dài', marker: null, nested: true },
            { lead: null, text: 'Chạy CI', marker: null, nested: false },
          ],
        },
        { kind: 'list', ordered: false, gapBefore: true, items: [{ lead: null, text: 'Sau dòng trống', marker: null, nested: false }] },
      ],
    },
  ]);
});
