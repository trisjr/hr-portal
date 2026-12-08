/** Thay mọi lần xuất hiện của URL và secret bằng `***` để chúng không lọt vào cột `error` hay log. */
export function masker(secrets: string[]): (text: string) => string {
  const words = secrets.filter((s) => s !== '');
  return (text) => words.reduce((t, w) => t.split(w).join('***'), text);
}
