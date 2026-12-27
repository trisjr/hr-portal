import { agentMessageCard } from '../notify/notification-card.js';
import type { Employee } from '../shared/model/employee.js';
import { isLogworkLink } from '../shared/model/logwork.js';
import type { AgentMessage, AgentMessageInput } from '../shared/ports/agent-messages.js';
import type { SiteDeps } from '../site/deps.js';

export const TITLE_MAX = 100;
export const CONTENT_MAX = 2000;

const EMPTY_REQUEST_ID = 'requestId must not be empty. Send a new unique id, e.g. a UUID, for each new message.';
const REQUEST_ID_REUSED = 'This requestId was already used for a different message. Send a new requestId to send a new message.';
const BAD_TITLE = `title must be 1 to ${TITLE_MAX} characters.`;
const BAD_CONTENT = `content must be 1 to ${CONTENT_MAX} characters.`;
const MARKDOWN_LINK =
  'title and content must not contain Markdown links or images. Put one link in the link field, or write the plain URL in the content.';
const BAD_LINK = 'link must be one http or https URL.';
const EMPTY_PERSON = 'person must be the email or short name of one colleague.';
const UNKNOWN_PERSON = 'No single active person with an email matches person. Ask the user for the exact email or short name.';
const FAILED = 'Teams did not accept this message. Tell the user. To try again, send it with a new requestId.';

/**
 * Link Markdown giấu đích sau chữ: `[chữ](url)`, `![ảnh](url)`, và dòng định nghĩa `[nhãn]: url` của link kiểu tham
 * chiếu. URL viết trần thì được.
 */
const hasMarkdownLink = (s: string) => /\]\(|\]:\s*<?(?:[a-z][a-z0-9+.-]*:\S|\/\/)/i.test(s);

/** Tin agent như agent gửi vào tool, chưa cắt khoảng trắng. */
export interface AgentMessageRequest {
  person: string;
  title: string;
  content: string;
  link?: string;
  requestId: string;
}

export type SendResult = { ok: false; message: string } | { ok: true; status: 'queued' | 'sent' | 'failed'; message?: string };

const refused = (message: string): SendResult => ({ ok: false, message });

/** Lời báo khi tin phạm luật, không cần đọc dữ liệu; `null` khi được. */
function rejectionOf(m: AgentMessageInput): string | null {
  if (m.title === '' || m.title.length > TITLE_MAX) return BAD_TITLE;
  if (m.content === '' || m.content.length > CONTENT_MAX) return BAD_CONTENT;
  if (hasMarkdownLink(m.title) || hasMarkdownLink(m.content)) return MARKDOWN_LINK;
  if (m.link !== null && !isLogworkLink(m.link)) return BAD_LINK;
  if (m.person === '') return EMPTY_PERSON;
  return null;
}

const sameInput = (a: AgentMessageInput, b: AgentMessageInput) =>
  a.person === b.person && a.title === b.title && a.content === b.content && a.link === b.link;

/** Trả lời cho lượt gọi lại: trạng thái của tin đã có, hoặc từ chối khi tin khác. Không trả lỗi thô của flow. */
function repeated(existing: AgentMessage, input: AgentMessageInput): SendResult {
  if (!sameInput(existing.input, input)) return refused(REQUEST_ID_REUSED);
  if (existing.status === 'FAILED') return { ok: true, status: 'failed', message: FAILED };
  return { ok: true, status: existing.status === 'SENT' ? 'sent' : 'queued' };
}

/** Đúng một người `Active` có email khớp `person` (viết thường) theo email hay Tên ngắn; không thì `null`. */
function findPerson(employees: Employee[], person: string): Employee | null {
  const matches = employees.filter(
    (e) => e.active && e.email !== '' && (e.email.toLowerCase() === person || e.shortName?.toLowerCase() === person),
  );
  return matches.length === 1 ? matches[0]! : null;
}

/**
 * Nhận một Tin agent của `sender` (ADR 0018) vào hàng đợi, không chờ Teams. Lượt gọi lại cùng `requestId` được nhận ra
 * trước khi tìm người nhận, nên vẫn trả trạng thái khi người nhận đã nghỉ. Chỉ tin mới được nhận mới ghi log, không kèm
 * nội dung.
 */
export async function sendAgentMessage(
  deps: Pick<SiteDeps, 'employeeRepo' | 'logger'>,
  { store, kick }: NonNullable<SiteDeps['agentMessages']>,
  { actor: sender, tokenId }: { actor: Employee; tokenId: string },
  r: AgentMessageRequest,
): Promise<SendResult> {
  if (r.requestId.trim() === '') return refused(EMPTY_REQUEST_ID);
  const input: AgentMessageInput = {
    person: r.person.trim().toLowerCase(),
    title: r.title.trim(),
    content: r.content.trim(),
    link: r.link?.trim() ?? null,
  };
  const rejection = rejectionOf(input);
  if (rejection !== null) return refused(rejection);
  const existing = await store.find(sender.personnelId, r.requestId);
  if (existing !== null) return repeated(existing, input);
  // Repo gốc, không qua cache: người vừa bị `import:hr` cho nghỉ không nhận tin nữa.
  const person = findPerson(await deps.employeeRepo.list(), input.person);
  if (person === null) return refused(UNKNOWN_PERSON);
  const { added, message } = await store.add({
    senderId: sender.personnelId,
    tokenId,
    requestId: r.requestId,
    input,
    recipient: person.email,
    target: 'user',
    card: agentMessageCard({ ...input, senderName: sender.fullName }),
  });
  // Lượt gọi lại chạy cùng lúc đã thêm trước.
  if (!added) return repeated(message, input);
  deps.logger.info('Nhận Tin agent qua MCP', { senderId: sender.personnelId, target: 'user', key: message.key, tokenId });
  kick();
  return { ok: true, status: 'queued' };
}
