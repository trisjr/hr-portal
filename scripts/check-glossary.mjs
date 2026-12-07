// Chặn tên code nằm trong _Avoid_ của GLOSSARY.md. Chỉ token viết trong backtick mới bị chặn,
// vì phần còn lại của _Avoid_ là từ ngữ trong tài liệu, không phải tên code.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const avoided = readFileSync('GLOSSARY.md', 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('_Avoid_:'))
  .flatMap((line) => [...line.matchAll(/`([A-Za-z_]\w*)`/g)].map((m) => m[1]));

const files = execFileSync('git', ['ls-files', '-z', 'apps', 'packages'], { encoding: 'utf8' })
  .split('\0')
  .filter((f) => /\.(ts|tsx)$/.test(f));

const hits = [];
for (const file of files) {
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((text, i) => {
      for (const token of avoided) {
        const name = text.match(new RegExp(`\\w*${token}\\w*`))?.[0];
        if (name) hits.push(`${file}:${i + 1}: ${name} dùng tên ${token} mà GLOSSARY.md xếp vào _Avoid_`);
      }
    });
}

if (hits.length > 0) {
  console.error(hits.join('\n'));
  process.exit(1);
}
