/** Một ký tự, viết thẳng hoặc escape kiểu JSON (`\/`, `\"`, `\u0026`). */
function charPattern(char: string): string {
  const hex = char.charCodeAt(0).toString(16).padStart(4, '0');
  const anyCaseHex = hex.replace(/[a-f]/g, (h) => `[${h}${h.toUpperCase()}]`);
  // Viết ký tự bằng mã của nó để không phải escape cho RegExp. Gạch chéo ngược thử trước, để che cả dấu gạch đó.
  const literal = `\\u${hex}`;
  return `(?:\\\\u${anyCaseHex}|\\\\${literal}|${literal})`;
}

/** Chữ ký `sig` trong URL trigger của flow: riêng nó đã đủ để gọi flow. Cả bản viết trong URL lẫn bản đã giải mã. */
function signaturesOf(secret: string): string[] {
  const raw = /[?&]sig=([^&#]*)/.exec(secret)?.[1] ?? '';
  return [raw, URL.parse(secret)?.searchParams.get('sig') ?? ''];
}

/** Thay URL, chữ ký `sig` của URL và secret bằng `***`, kể cả bản escape trong JSON, để chúng không lọt vào cột `error` hay log. */
export function masker(secrets: string[]): (text: string) => string {
  const words = [...secrets, ...secrets.flatMap(signaturesOf)].filter((s) => s !== '');
  const patterns = words.map((w) => new RegExp(w.split('').map(charPattern).join(''), 'g'));
  return (text) => patterns.reduce((t, p) => t.replace(p, '***'), text);
}
