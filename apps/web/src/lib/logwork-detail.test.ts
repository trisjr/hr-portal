import { expect, test } from 'vitest';
import { parseDetail } from './logwork-detail';

test('Chi tiết kiểu báo cáo: nhãn đầu dòng, gạch đầu dòng gom thành danh sách, nhãn trong mục', () => {
  const detail = [
    'Goal: Let people write a long detail.',
    'Changes:',
    '- Data: nullable detail column; old rows stay NULL.',
    '- Rules (apps/api/src/bot/handlers/logwork.ts): trim, empty means null.',
    '* Not changed: ClickUp archive.',
    'Result: pnpm test green.',
  ].join('\n');
  expect(parseDetail(detail)).toEqual([
    { kind: 'line', lead: 'Goal:', text: 'Let people write a long detail.', gapBefore: false },
    { kind: 'line', lead: 'Changes:', text: '', gapBefore: false },
    {
      kind: 'list',
      ordered: false,
      gapBefore: false,
      underLead: true,
      items: [
        { lead: 'Data:', text: 'nullable detail column; old rows stay NULL.', marker: null, nested: false },
        { lead: 'Rules (apps/api/src/bot/handlers/logwork.ts):', text: 'trim, empty means null.', marker: null, nested: false },
        { lead: 'Not changed:', text: 'ClickUp archive.', marker: null, nested: false },
      ],
    },
    { kind: 'line', lead: 'Result:', text: 'pnpm test green.', gapBefore: false },
  ]);
});

test('dòng trống ngăn đoạn (nhiều dòng trống như một, bỏ ở hai đầu), \\r\\n như \\n, nhãn tiếng Việt', () => {
  expect(parseDetail('\r\nCách làm: tách gateway\r\nVướng: test cũ\r\n\r\n\r\nKết quả: chờ review\n\n')).toEqual([
    { kind: 'line', lead: 'Cách làm:', text: 'tách gateway', gapBefore: false },
    { kind: 'line', lead: 'Vướng:', text: 'test cũ', gapBefore: false },
    { kind: 'line', lead: 'Kết quả:', text: 'chờ review', gapBefore: true },
  ]);
});

test.each([
  ['https://github.com/trisjr/hr-portal/pull/295'],
  ['10:30 họp với HR'],
  ['Goal:không có khoảng trắng'],
  ['Hôm nay em đã làm các việc sau:'],
  ['-5 điểm vẫn là chữ thường'],
  ['**Đậm** kiểu markdown giữ nguyên'],
])('không phải nhãn hay mục: %s', (line) => {
  expect(parseDetail(line)).toEqual([{ kind: 'line', lead: null, text: line, gapBefore: false }]);
});

test('mục đánh số giữ số như đã gõ, tách khỏi gạch đầu dòng; mục thụt lề là mục con; dòng thụt lề sau mục là phần tiếp', () => {
  const detail = ['1. Dựng route', '2) Viết test', '  - case rỗng', '    và case quá dài', '- Chạy CI', '', '- Sau dòng trống'].join('\n');
  expect(parseDetail(detail)).toEqual([
    {
      kind: 'list',
      ordered: true,
      gapBefore: false,
      underLead: false,
      items: [
        { lead: null, text: 'Dựng route', marker: '1.', nested: false },
        { lead: null, text: 'Viết test', marker: '2)', nested: false },
      ],
    },
    {
      kind: 'list',
      ordered: false,
      gapBefore: false,
      underLead: false,
      items: [
        { lead: null, text: 'case rỗng\nvà case quá dài', marker: null, nested: true },
        { lead: null, text: 'Chạy CI', marker: null, nested: false },
      ],
    },
    { kind: 'list', ordered: false, gapBefore: true, underLead: false, items: [{ lead: null, text: 'Sau dòng trống', marker: null, nested: false }] },
  ]);
});

test('danh sách ngay sau dòng có nhãn là ý con của nhãn đó; sau dòng không nhãn hay sau dòng trống thì không', () => {
  const underLead = (detail: string) => parseDetail(detail).flatMap((b) => (b.kind === 'list' ? [b.underLead] : []));
  expect(underLead('Vướng: hai việc\n- a\n- b')).toEqual([true]);
  expect(underLead('Hôm nay em đã làm các việc sau:\n- a')).toEqual([false]);
  expect(underLead('Changes:\n\n- a')).toEqual([false]);
});
