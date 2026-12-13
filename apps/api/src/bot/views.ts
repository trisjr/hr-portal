import type { CardIntent } from '../shared/ports/card-sender.js';
import type { BotDeps } from './deps.js';
import { approvalStateOf, approvalView } from './handlers/approval.js';
import { punchCardOf } from './punch-card.js';
import type { View } from './view.js';

/** Phần `BotDeps` đủ để dựng view; không gửi thông báo, không xuất file. */
export type ViewDeps = Omit<BotDeps, 'cards' | 'exporter' | 'rescanLeaves'>;

/** Các intent có view riêng; báo cáo, link file và cảnh báo vận hành không có view. */
export type ViewIntent = Extract<CardIntent, { kind: 'CHECK_IN' | 'CHECK_OUT' | 'APPROVAL' }>;

function requirePerson(personnelId: string | null, kind: ViewIntent['kind']): string {
  if (personnelId === null) throw new Error(`Màn ${kind} phải dành cho một người`);
  return personnelId;
}

/** Dựng view của một intent từ dữ liệu hiện tại; chỉ đọc. Thẻ Check-in, Check-out đọc qua `punchCardOf`. */
export async function viewOfIntent(deps: ViewDeps, personnelId: string | null, intent: ViewIntent, now: Date): Promise<View> {
  switch (intent.kind) {
    case 'CHECK_IN':
    case 'CHECK_OUT': {
      const pid = requirePerson(personnelId, intent.kind);
      return (await punchCardOf(deps, { personnelId: pid, card: intent.kind, workDate: intent.workDate, shift: intent.shift, now })).view;
    }
    case 'APPROVAL': {
      const [request, employees] = await Promise.all([deps.requests.get(intent.requestId), deps.employees.list()]);
      if (request === null) return { kind: 'notice', title: 'Approval', lines: ['Request not found.'] };
      return approvalView(deps, request, employees, await approvalStateOf(deps, request, employees, false));
    }
  }
}
