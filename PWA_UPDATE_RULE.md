# RULE — PWA tự cập nhật ngầm (không cần gỡ cài lại)

Rule nhỏ, chép sang dự án web nào cũng được. Đã áp dụng cho từ điển Kinh tế.

## 1. Triệu chứng

Deploy bản mới nhưng máy đã cài app (Add to Home Screen) vẫn hiện nội dung cũ.
Phải gỡ app cài lại mới thấy bản mới.

## 2. Nguyên nhân gốc (2 cái)

1. **File `sw.js` không đổi một byte nào giữa các lần deploy** → trình duyệt
   coi như cùng một worker, không thèm kiểm tra cập nhật, cache cũ
   (`entries.json`, tài sản...) được phục vụ mãi mãi.
2. Worker mới có về cũng nằm chờ (`waiting`) vì trang cũ đang mở; nếu web
   không tự gọi `SKIP_WAITING` thì bản mới không bao giờ được áp dụng.

## 3. Cách sửa (3 món, thiếu một là què)

### Món 1 — Mỗi lần build đóng dấu phiên bản mới vào `sw.js`

- Trong `sw.js` nguồn giữ một mốc: `const CACHE_NAME = 'tenapp-v1';`
- Script `postbuild` (chạy sau lệnh build, trước khi deploy) viết đè mốc đó
  trong **thư mục dist** (không đụng file nguồn, cây git không bẩn):
  `tenapp-<git-hash-ngắn>-<timestamp-base36>`.
- Mỗi deploy khác byte → trình duyệt luôn phát hiện cập nhật. Cache cũ bị
  handler `activate` xóa (chỉ giữ đúng `CACHE_NAME` hiện tại).

`package.json`:

```json
{
  "scripts": {
    "build": "vitepress build",
    "postbuild": "node scripts/stamp-sw.mjs"
  }
}
```

`scripts/stamp-sw.mjs` (rút gọn, bản đầy đủ xem repo từ điển):

```js
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const SW = 'đường-dẫn-tới/dist/sw.js';
let git = 'nogit';
try { git = execSync('git rev-parse --short HEAD').toString().trim(); } catch {}
const id = `tenapp-${git}-${Date.now().toString(36)}`;
const MARKER = "const CACHE_NAME = 'tenapp-v1';"; // khớp cả dòng, tránh thay nhầm comment
const s = fs.readFileSync(SW, 'utf8');
if (!s.includes(MARKER)) process.exit(0); // thiếu mốc thì bỏ qua
fs.writeFileSync(SW, s.replace(MARKER, `const CACHE_NAME = '${id}';`));
console.log('CACHE_NAME=' + id);
```

### Món 2 — Worker tự nhảy qua bản mới (`sw.js`)

```js
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE))
    .then(() => self.skipWaiting())); // không nằm chờ
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())); // chiếm quyền điều khiển ngay
});
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
```

### Món 3 — Phía web: áp dụng ngầm + rình cập nhật

```js
const reg = await navigator.serviceWorker.getRegistration();
if (reg) {
  const apply = () => reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
  if (reg.waiting) apply();
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => {
      if (w.state === 'installed' && navigator.serviceWorker.controller) apply();
    });
  });
  const poll = () => { try { reg.update(); } catch {} };
  setInterval(poll, 60 * 60 * 1000); // tab mở lâu vẫn bắt được bản mới
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}
navigator.serviceWorker.addEventListener('controllerchange', () => {
  if (document.hidden) location.reload(); // chỉ tải lại khi người dùng không nhìn
});
```

Kết quả: bản mới về và kích hoạt trong nền; tab đang đọc không bị giật;
lần mở app sau (hoặc tab ẩn tự tải lại) là bản mới. Không toast, không nút.

## 4. Checklist kiểm tra

1. Build 2 lần liên tiếp, `CACHE_NAME` trong `dist/sw.js` phải khác nhau.
2. Deploy, mở tab cũ đã cài → không cần làm gì; đóng mở lại app → thấy bản mới.
3. DevTools → Application → Service Workers: worker mới ở trạng thái
   activated sau một lần cập nhật, không kẹt ở waiting.
4. `/sw.js` phải có header `Cache-Control: no-cache` (trình duyệt/CDN mà
   cache file này thì mọi thứ trên vô nghĩa).

## 5. Bẫy

- **Precache mà có URL nào 404 là `install` chết** → worker mới không bao giờ
  lên, cập nhật tắc vĩnh viễn. Liệt kê precache phải khớp file thật trong dist.
- Đừng `location.reload()` vô điều kiện khi `controllerchange` — đang đọc mà
  web tự tải lại thì còn tệ hơn không cập nhật. Chỉ reload khi tab ẩn.
- `clients.claim()` khiến tab cũ dùng cache mới trong khi code cũ vẫn chạy:
  vô hại nếu dữ liệu đọc một lần lúc tải trang (như từ điển); web nào fetch
  liên tục thì tự cân nhắc.
- iOS Safari kiểm tra cập nhật lười hơn Chrome; lần mở app sau khi deploy
  có thể vẫn là bản cũ, mở lần nữa mới xong — đó là giới hạn của hệ điều
  hành, không phải lỗi web.
