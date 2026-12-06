// Tạo lại favicon và icon app trong apps/web/public từ một nguồn SVG duy nhất (BrandMark trên nền navy).
// Chạy: pnpm --filter @hr-portal/web icons. Cần macOS (dùng `sips` để vẽ SVG ra PNG); file .ico tự ghép từ PNG.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const NAVY = '#0a1c2e';

// Vòng detector đứt đoạn, vòng trong và lõi; nét dày hơn BrandMark trong UI để còn đọc được ở 16px.
const MARK = `<g fill="none">
  <circle cx="16" cy="16" r="12" stroke="#6aa6de" stroke-width="2.25" stroke-dasharray="6.4 3.025" transform="rotate(-90 16 16)"/>
  <circle cx="16" cy="16" r="6.75" stroke="#6aa6de" stroke-width="1.75" opacity="0.75"/>
  <circle cx="16" cy="16" r="2.75" fill="#d6e6f5"/>
</g>`;

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"${size ? ` width="${size}" height="${size}"` : ''}>\n${body}\n</svg>\n`;

// Favicon: ô bo góc. Icon app: nền phủ kín (iOS/Android tự cắt góc), mark thu 78% để nằm trong vùng an toàn maskable 80%.
const tile = (size) => svg(size, `<rect width="32" height="32" rx="7" fill="${NAVY}"/>\n${MARK}`);
const fullBleed = (size) =>
  svg(size, `<rect width="32" height="32" fill="${NAVY}"/>\n<g transform="translate(16 16) scale(0.78) translate(-16 -16)">${MARK}</g>`);

const work = mkdtempSync(path.join(tmpdir(), 'hr-icons-'));

/** Vẽ SVG ra PNG 512px bằng sips rồi thu về `size`; trả về đường dẫn PNG. */
function render(name, source, size) {
  const svgFile = path.join(work, `${name}.svg`);
  const big = path.join(work, `${name}-512.png`);
  const out = path.join(work, `${name}-${size}.png`);
  writeFileSync(svgFile, source);
  execFileSync('sips', ['-s', 'format', 'png', svgFile, '--out', big], { stdio: 'ignore' });
  execFileSync('sips', ['-z', String(size), String(size), big, '--out', out], { stdio: 'ignore' });
  return out;
}

/** ICO chứa PNG nguyên khối (được hỗ trợ từ Windows Vista): header 6 byte, mỗi ảnh một mục 16 byte, rồi dữ liệu PNG. */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, at);
    header.writeUInt8(size >= 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

try {
  writeFileSync(path.join(PUBLIC_DIR, 'favicon.svg'), tile());
  const icoPngs = [16, 32, 48].map((size) => ({ size, data: readFileSync(render('tile', tile(512), size)) }));
  writeFileSync(path.join(PUBLIC_DIR, 'favicon.ico'), ico(icoPngs));
  for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
    writeFileSync(path.join(PUBLIC_DIR, file), readFileSync(render('full', fullBleed(512), size)));
  }
  console.log(`Đã tạo icon trong ${PUBLIC_DIR}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
