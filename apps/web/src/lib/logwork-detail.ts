/**
 * Chi tiết dòng logwork là chữ thuần, lưu nguyên văn. Khi hiển thị thì tách theo dòng để thấy cấu trúc người viết đã gõ:
 * gạch đầu dòng (`-`, `*`, `•`), mục đánh số (`1.`, `1)`), dòng trống ngăn đoạn, nhãn ngắn đầu dòng (`Kết quả:`).
 * Không phải markdown: không có chữ đậm, link hay HTML, chữ hiện đúng như đã gõ (trừ ký hiệu gạch đầu dòng).
 */

/** Nhãn đầu dòng, gồm cả dấu ":"; `null` khi dòng không mở bằng nhãn. `text` là phần sau nhãn, có thể rỗng. */
type Led = { lead: string | null; text: string };

/** Một mục của danh sách. `marker`: số như đã gõ (`2.`) ở mục đánh số, `null` ở gạch đầu dòng. `nested`: dòng thụt lề. */
export type DetailItem = Led & { marker: string | null; nested: boolean };

/**
 * `gapBefore`: có dòng trống ngay trước khối (không tính đầu Chi tiết). `underLead`: danh sách đứng ngay sau một dòng mở bằng
 * nhãn (`Changes:`), là các ý con của mục đó nên thụt thêm một bậc.
 */
export type DetailBlock =
  | (Led & { kind: 'line'; gapBefore: boolean })
  | { kind: 'list'; ordered: boolean; items: DetailItem[]; gapBefore: boolean; underLead: boolean };

const ITEM = /^(\s*)(?:[-*•]|(\d{1,3}[.)]))\s+(.*)$/u;
/** Nhãn mở bằng chữ cái, không chứa ":", tối đa 48 ký tự; sau ":" là khoảng trắng hoặc hết dòng (`https://`, `10:30` không phải nhãn). */
const LEAD = /^(\p{L}[^:]{0,47}:)(?:\s+(.*))?$/u;
/** Nhãn dài hơn 4 từ là một câu kết thúc bằng ":", không phải nhãn. */
const LEAD_MAX_WORDS = 4;

function splitLead(line: string): Led {
  const m = LEAD.exec(line);
  if (m === null || m[1]!.split(/\s+/).length > LEAD_MAX_WORDS) return { lead: null, text: line };
  return { lead: m[1]!, text: m[2] ?? '' };
}

/**
 * Các khối hiển thị của một Chi tiết. Mục liền nhau cùng loại (gạch đầu dòng hay đánh số) gom thành một danh sách; dòng
 * thụt lề ngay sau một mục là phần tiếp của mục đó (giữ xuống dòng); các dòng khác mỗi dòng một khối.
 */
export function parseDetail(detail: string): DetailBlock[] {
  const blocks: DetailBlock[] = [];
  let gap = false;
  for (const line of detail.split(/\r?\n/)) {
    if (line.trim() === '') {
      gap = blocks.length > 0;
      continue;
    }
    const last = blocks.at(-1);
    const item = ITEM.exec(line);
    if (item !== null) {
      const [, indent = '', marker, rest = ''] = item;
      const ordered = marker !== undefined;
      const next: DetailItem = { ...splitLead(rest), marker: marker ?? null, nested: indent !== '' };
      if (!gap && last?.kind === 'list' && last.ordered === ordered) last.items.push(next);
      else blocks.push({ kind: 'list', ordered, items: [next], gapBefore: gap, underLead: !gap && last?.kind === 'line' && last.lead !== null });
    } else if (!gap && last?.kind === 'list' && /^\s/.test(line)) {
      last.items.at(-1)!.text += `\n${line.trim()}`;
    } else {
      blocks.push({ kind: 'line', ...splitLead(line), gapBefore: gap });
    }
    gap = false;
  }
  return blocks;
}
