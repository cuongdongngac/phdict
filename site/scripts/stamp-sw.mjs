// Đóng dấu phiên bản duy nhất vào dist/sw.js sau mỗi lần build (PWA_UPDATE_RULE.md).
// Chạy qua script "postbuild", chỉ sửa file trong dist, không đụng sw.js nguồn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url)); // site/scripts
const SW = path.join(here, '..', '.vitepress', 'dist', 'sw.js');
const MARKER = "const CACHE_NAME = 'oxford-ph-dict-v1';"; // khớp cả dòng mốc trong sw.js nguồn

let git = 'nogit';
try {
  git = execSync('git rev-parse --short HEAD', { cwd: path.join(here, '..', '..') }).toString().trim() || 'nogit';
} catch {
  /* không có git (build từ bản giải nén): vẫn duy nhất nhờ timestamp */
}

const id = `oxford-ph-dict-${git}-${Date.now().toString(36)}`;

let s;
try {
  s = fs.readFileSync(SW, 'utf8');
} catch {
  console.log('stamp-sw: dist/sw.js chưa có, bỏ qua.');
  process.exit(0);
}
if (!s.includes(MARKER)) {
  console.log('stamp-sw: không thấy mốc CACHE_NAME, bỏ qua.');
  process.exit(0);
}
fs.writeFileSync(SW, s.replace(MARKER, `const CACHE_NAME = '${id}';`));
console.log('CACHE_NAME=' + id);
