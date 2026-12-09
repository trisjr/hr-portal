// Tạo lại favicon và icon app trong apps/web/public từ một nguồn SVG duy nhất (logo Tenomad của BrandMark trên nền trắng).
// Chạy: pnpm --filter @hr-portal/web icons. Cần macOS (dùng `sips` để vẽ SVG ra PNG); file .ico tự ghép từ PNG.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const BACKGROUND = '#ffffff';

// Logo Tenomad, cùng path với BrandMark (theme sáng); toạ độ gốc 247.49 x 248.28.
const MARK_SIZE = 248.28;
const MARK_PATHS = `<path fill="#ffb501" d="M16.75 38.32L16.75 209.96L0.01 190.56L0.01 57.79ZM49.5 0.21L49.5 247.92L32.75 228.51L32.75 19.7ZM214.75 19.67L214.75 228.57L197.81 248.28L197.81 0.03ZM247.49 57.61L247.49 190.47L230.75 209.95L230.75 38.21ZM66 17.98L181.5 151.85L181.5 177.65L66 43.78ZM66 68.69L181.5 202.56L181.5 228.37L66 94.5ZM135.86 98.95L102.91 137.28L91.77 124.37L124.72 86.04ZM156.87 123.31L123.92 161.64L112.8 148.75L145.75 110.42Z"/>
<path fill="#444" d="M198.31 26.29L146.46 86.61L135.32 73.7L198.23 0.52L198.31 0.61ZM92.14 149.81L49.25 199.71L49.25 173.85L81 136.9ZM198.31 75.09L167.48 110.97L156.35 98.08L198.31 49.26ZM113.16 174.17L49.63 248.08L49.25 247.63L49.25 222.69L102.03 161.28Z"/>
<path fill="#363636" d="M198.31 26.29L189.81 36.18L189.81 10.31L198.23 0.52L198.31 0.61ZM57.75 189.82L49.25 199.71L49.25 173.85L57.75 163.96ZM198.31 75.09L189.81 84.98L189.81 59.15L198.31 49.26ZM57.75 238.63L49.63 248.08L49.25 247.63L49.25 222.69L57.75 212.8Z"/>
<path fill="#cc9101" d="M135.86 98.95L141.24 105.19L130.13 118.12L124.75 111.87ZM156.87 123.31L162.26 129.55L151.15 142.47L145.76 136.23ZM114.02 124.35L119.41 130.59L108.29 143.52L102.91 137.28ZM135.04 148.71L140.42 154.95L129.31 167.88L123.92 161.64Z"/>`;

/** Đặt logo vào ô 32x32 với cạnh `side`, căn giữa. */
const mark = (side) =>
  `<g transform="translate(${(32 - side) / 2} ${(32 - side) / 2}) scale(${(side / MARK_SIZE).toFixed(5)})">\n${MARK_PATHS}\n</g>`;

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"${size ? ` width="${size}" height="${size}"` : ''}>\n${body}\n</svg>\n`;

// Favicon: ô trắng bo góc, logo cạnh 28 cho to nhất có thể ở 16px. Icon app: nền phủ kín (iOS/Android tự cắt góc),
// logo cạnh 21 để mọi điểm nằm trong vòng tròn an toàn maskable (bán kính 40% cạnh).
const tile = (size) => svg(size, `<rect width="32" height="32" rx="7" fill="${BACKGROUND}"/>\n${mark(28)}`);
const fullBleed = (size) => svg(size, `<rect width="32" height="32" fill="${BACKGROUND}"/>\n${mark(21)}`);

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
