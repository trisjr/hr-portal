/**
 * Chi tiết dòng logwork là chữ thuần, lưu nguyên văn. Khi hiển thị thì tách theo dòng để thấy cấu trúc người viết đã gõ:
 * nhãn ngắn đầu dòng (`Kết quả:`) mở một mục, gạch đầu dòng (`-`, `*`, `•`), mục đánh số (`1.`, `1)`), dòng trống ngăn đoạn.
 * Không phải markdown: không có chữ đậm, link hay HTML, chữ hiện đúng như đã gõ (trừ ký hiệu gạch đầu dòng và dấu ":" cuối
 * nhãn của mục).
 */

/**
 * Một ý của danh sách. `lead`: nhãn đầu ý, gồm cả dấu ":"; `null` khi ý không mở bằng nhãn. `marker`: số như đã gõ (`2.`) ở
 * ý đánh số, `null` ở gạch đầu dòng. `nested`: dòng thụt lề.
 */
export type DetailItem = { lead: string | null; text: string; marker: string | null; nested: boolean };

/** `gapBefore`: có dòng trống ngay trước khối (không tính khối đầu của mục). */
export type DetailBlock =
  | { kind: 'line'; text: string; gapBefore: boolean }
  | { kind: 'list'; ordered: boolean; items: DetailItem[]; gapBefore: boolean };

/** Một mục của Chi tiết: mọi khối từ nhãn mở mục tới nhãn sau. `label` không có dấu ":"; `null` là phần đứng trước nhãn đầu tiên. */
export type DetailSection = { label: string | null; blocks: DetailBlock[] };

const ITEM = /^(\s*)(?:[-*•]|(\d{1,3}[.)]))\s+(.*)$/u;
/** Nhãn mở bằng chữ cái, không chứa ":", tối đa 48 ký tự; sau ":" là khoảng trắng hoặc hết dòng (`https://`, `10:30` không phải nhãn). */
const LEAD = /^(\p{L}[^:]{0,47}:)(?:\s+(.*))?$/u;
/** Nhãn dài hơn 4 từ là một câu kết thúc bằng ":", không phải nhãn. */
const LEAD_MAX_WORDS = 4;

function splitLead(line: string): { lead: string | null; text: string } {
  const m = LEAD.exec(line);
  if (m === null || m[1]!.split(/\s+/).length > LEAD_MAX_WORDS) return { lead: null, text: line };
  return { lead: m[1]!, text: m[2] ?? '' };
}

/**
 * Các mục hiển thị của một Chi tiết. Dòng mở bằng nhãn bắt đầu một mục mới; các dòng sau đó thuộc mục này. Ý liền nhau cùng
 * loại (gạch đầu dòng hay đánh số) gom thành một danh sách; dòng thụt lề ngay sau một ý là phần tiếp của ý đó (giữ xuống
 * dòng); các dòng khác mỗi dòng một khối.
 */
export function parseDetail(detail: string): DetailSection[] {
  const sections: DetailSection[] = [];
  let gap = false;
  for (const line of detail.split(/\r?\n/)) {
    if (line.trim() === '') {
      gap = true;
      continue;
    }
    const item = ITEM.exec(line);
    const { lead, text } = splitLead(line);
    const last = sections.at(-1)?.blocks.at(-1);
    if (item === null && lead !== null) {
      sections.push({ label: lead.slice(0, -1).trimEnd(), blocks: text === '' ? [] : [{ kind: 'line', text, gapBefore: false }] });
    } else if (item === null && !gap && last?.kind === 'list' && /^\s/.test(line)) {
      last.items.at(-1)!.text += `\n${line.trim()}`;
    } else {
      if (sections.length === 0) sections.push({ label: null, blocks: [] });
      const { blocks } = sections.at(-1)!;
      const gapBefore = gap && blocks.length > 0;
      if (item === null) {
        blocks.push({ kind: 'line', text: line, gapBefore });
      } else {
        const [, indent = '', marker, rest = ''] = item;
        const ordered = marker !== undefined;
        const next: DetailItem = { ...splitLead(rest), marker: marker ?? null, nested: indent !== '' };
        if (!gap && last?.kind === 'list' && last.ordered === ordered) last.items.push(next);
        else blocks.push({ kind: 'list', ordered, items: [next], gapBefore });
      }
    }
    gap = false;
  }
  return sections;
}
