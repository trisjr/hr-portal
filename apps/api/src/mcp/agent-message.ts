import { agentMessageCard } from '../notify/notification-card.js';
import type { Employee } from '../shared/model/employee.js';
import { isLogworkLink } from '../shared/model/logwork.js';
import type { NotificationTarget } from '../shared/model/notification.js';
import { AGENT_MESSAGE_LIMITS, type AgentMessage, type AgentMessageInput } from '../shared/ports/agent-messages.js';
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
const ONE_RECIPIENT = 'Send exactly one of project (a project code) or person (an email or short name).';
const UNKNOWN_PERSON = 'No single active person with an email matches person. Ask the user for the exact email or short name.';
const UNKNOWN_PROJECT = 'No project has this code. Send the code of a project with hasChat true, exactly as listed by get_logwork_context.';
const INACTIVE_PROJECT = 'This project is no longer active, so messages cannot be sent to its chat.';
const NO_CHAT = 'This project has no Teams group chat. An Admin can add one on the Logwork projects page.';
const ADMIN_CHAT = 'The chat of this project is the Admin chat, which agents cannot message. An Admin must set another chat for the project.';
const LIMIT_MINUTES = AGENT_MESSAGE_LIMITS.windowMs / 60_000;
/** Lượt bị từ chối không được lưu, nên gửi lại bằng chính `requestId` đó được. */
const LIMITED = {
  person: `Not sent: this person has already sent ${AGENT_MESSAGE_LIMITS.perPerson} messages in the last ${LIMIT_MINUTES} minutes. Wait a few minutes, then make the same call again.`,
  company: `Not sent: the whole company has already sent ${AGENT_MESSAGE_LIMITS.company} agent messages in the last ${LIMIT_MINUTES} minutes. Wait a few minutes, then make the same call again.`,
};
/** Hạn mức, nói cho agent trong mô tả tool. */
export const LIMITS_NOTE = `Limits: ${AGENT_MESSAGE_LIMITS.perPerson} messages per person and ${AGENT_MESSAGE_LIMITS.company} for the whole company in any ${LIMIT_MINUTES} minutes. Over a limit, wait a few minutes before trying again.`;
const FAILED = 'Teams did not accept this message. Tell the user. To try again, send it with a new requestId.';

/**
 * Link Markdown giấu đích sau chữ: `[chữ](url)`, `![ảnh](url)`, và dòng định nghĩa `[nhãn]: url` của link kiểu tham
 * chiếu. URL viết trần thì được.
 */
const hasMarkdownLink = (s: string) => /\]\(|\]:\s*<?(?:[a-z][a-z0-9+.-]*:\S|\/\/)/i.test(s);

/** Tin agent như agent gửi vào tool, chưa cắt khoảng trắng. */
export interface AgentMessageRequest {
  project?: string;
  person?: string;
  title: string;
  content: string;
  link?: string;
  requestId: string;
}

export type SendResult = { ok: false; message: string } | { ok: true; status: 'queued' | 'sent' | 'failed'; message?: string };

const refused = (message: string): SendResult => ({ ok: false, message });

/** Lời báo khi tin phạm luật, không cần đọc dữ liệu; `null` khi được. */
function rejectionOf(m: AgentMessageInput): string | null {
  if ((m.project === null) === (m.person === null)) return ONE_RECIPIENT;
  if (m.title === '' || m.title.length > TITLE_MAX) return BAD_TITLE;
  if (m.content === '' || m.content.length > CONTENT_MAX) return BAD_CONTENT;
  if (hasMarkdownLink(m.title) || hasMarkdownLink(m.content)) return MARKDOWN_LINK;
  if (m.link !== null && !isLogworkLink(m.link)) return BAD_LINK;
  return null;
}

const sameInput = (a: AgentMessageInput, b: AgentMessageInput) =>
  a.project === b.project && a.person === b.person && a.title === b.title && a.content === b.content && a.link === b.link;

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

/** Nơi nhận của tin: Nhóm dự án của dự án có mã `project`, hoặc chat 1-1 với `person`; không gửi được thì lời báo. */
async function recipientOf(
  deps: Pick<SiteDeps, 'employeeRepo' | 'logworkProjects' | 'adminChatId'>,
  { project: code, person }: AgentMessageInput,
): Promise<{ recipient: string; target: NotificationTarget } | { error: string }> {
  if (code === null) {
    // Repo gốc, không qua cache: người vừa bị `import:hr` cho nghỉ không nhận tin nữa.
    const found = findPerson(await deps.employeeRepo.list(), person!);
    return found === null ? { error: UNKNOWN_PERSON } : { recipient: found.email, target: 'user' };
  }
  const project = (await deps.logworkProjects.list()).find((p) => p.code?.toLowerCase() === code);
  if (project === undefined) return { error: UNKNOWN_PROJECT };
  if (!project.active) return { error: INACTIVE_PROJECT };
  if (project.chatId === null) return { error: NO_CHAT };
  // Kiểm lại lúc gửi: `NOTIFY_ADMIN_CHAT_ID` có thể đổi sau khi dự án đã lưu ID.
  if (project.chatId === deps.adminChatId) return { error: ADMIN_CHAT };
  return { recipient: project.chatId, target: 'group' };
}

/** Chữ định danh agent gửi: cắt khoảng trắng, viết thường; thiếu hoặc rỗng thì `null`. */
const idOf = (s: string | undefined) => s?.trim().toLowerCase() || null;

/**
 * Nhận một Tin agent của `sender` (ADR 0018) vào hàng đợi khi còn hạn mức, không chờ Teams. Lượt gọi lại cùng `requestId` được nhận ra
 * trước khi tìm nơi nhận và kiểm hạn mức, nên vẫn trả trạng thái khi người nhận đã nghỉ hay dự án đã đổi nhóm. Chỉ tin mới được nhận mới ghi log, không kèm
 * nội dung.
 */
export async function sendAgentMessage(
  deps: Pick<SiteDeps, 'employeeRepo' | 'logworkProjects' | 'adminChatId' | 'logger'>,
  { store, kick }: NonNullable<SiteDeps['agentMessages']>,
  { actor: sender, tokenId }: { actor: Employee; tokenId: string },
  r: AgentMessageRequest,
): Promise<SendResult> {
  if (r.requestId.trim() === '') return refused(EMPTY_REQUEST_ID);
  const input: AgentMessageInput = {
    project: idOf(r.project),
    person: idOf(r.person),
    title: r.title.trim(),
    content: r.content.trim(),
    link: r.link?.trim() ?? null,
  };
  const rejection = rejectionOf(input);
  if (rejection !== null) return refused(rejection);
  const existing = await store.find(sender.personnelId, r.requestId);
  if (existing !== null) return repeated(existing, input);
  const to = await recipientOf(deps, input);
  if ('error' in to) return refused(to.error);
  const result = await store.add({
    senderId: sender.personnelId,
    tokenId,
    requestId: r.requestId,
    input,
    ...to,
    card: agentMessageCard({ ...input, senderName: sender.fullName }),
  });
  if ('limited' in result) return refused(LIMITED[result.limited]);
  const { added, message } = result;
  // Lượt gọi lại chạy cùng lúc đã thêm trước.
  if (!added) return repeated(message, input);
  deps.logger.info('Nhận Tin agent qua MCP', { senderId: sender.personnelId, target: to.target, key: message.key, tokenId });
  kick();
  return { ok: true, status: 'queued' };
}
