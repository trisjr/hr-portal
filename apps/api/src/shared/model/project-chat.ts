// Nhóm dự án (`ProjectChat`, ADR 0018): đọc ID group chat Teams từ chữ Admin dán vào.

/** ID group chat Teams. Channel là `@thread.tacv2`, chat 1-1 là `@unq.gbl.spaces`: không khớp. */
const GROUP_CHAT_ID = /19:[\w-]+@thread\.v2(?![\w.])/g;
/** `%3A` trong URL bị chép tay thành `:3A`: trông đúng dạng nhưng Teams không có chat này. */
const MISCOPIED_ID = /^19:3a[0-9a-f]{32}@/i;

/** ID group chat trong `text`: chính ID, hoặc URL chat Teams (đã mã hóa phần trăm hay chưa). Không có đúng một ID thì `null`. */
export function groupChatIdOf(text: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(text.trim());
  } catch {
    return null;
  }
  const [id, ...others] = new Set(decoded.match(GROUP_CHAT_ID) ?? []);
  if (id === undefined || others.length > 0 || MISCOPIED_ID.test(id)) return null;
  return decoded === id || /^https:\/\//i.test(decoded) ? id : null;
}
