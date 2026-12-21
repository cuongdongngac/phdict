# RULE — Dựng web từ điển song ngữ Anh–Việt (VitePress)

> Tài liệu quy chuẩn để dựng một web tra từ điển mới từ dữ liệu Lexonomy/XML + PDF gốc, không cần trao đổi lại từ đầu. Đọc kèm `NAVIGATION_RULE.md` (ghim thanh điều hướng) khi làm phần giao diện và `PWA_UPDATE_RULE.md` khi đụng tới Service Worker/deploy.
>
> Từ điển mẫu đã áp dụng thành công: Oxford Dictionary of Public Health (5.190 mục từ).

---

## 0. Đầu vào cần có trước khi bắt đầu

- [ ] File XML từ điển (xuất từ Lexonomy hoặc dựng từ docx). Đặt ở gốc repo, ví dụ `phdict.xml`.
- [ ] PDF sách gốc (để lấy hình). Có thêm file docx càng tốt (để đối chiếu công thức + ảnh nhúng).
- [ ] Tên rút gọn của từ điển (đặt tên repo, tiêu đề web, ví dụ `phdict`).
- [ ] Quyết định: giữ quy ước VI/EN 1 cột + nút `+EN/+VI` (mặc định của rule này, không làm 2 cột).

---

## 1. Kiến trúc & tổ chức thư mục

```
<ten-tu-dien>/
  phdict.xml                 Nguồn Lexonomy (UTF-8). Commit.
  NAVIGATION_RULE.md         Rule ghim điều hướng (dùng chung). Commit.
  PWA_UPDATE_RULE.md           Rule tự cập nhật PWA ngầm (dùng chung). Commit.
  BILINGUAL_DICT_RULE.md     File này. Commit.
  package.json               Script delegate về site/ (dev/build/preview/convert/check).
  .gitignore                 node_modules/, dist, cache, _work/. KHÔNG ignore entries.json.
  _tools/
    package.json             Deps riêng cho tool PDF (pdfjs-dist, @napi-rs/canvas).
    lexonomy-to-json.mjs     Bộ chuyển đổi XML -> JSON (xem mục 2).
    check-dict.mjs           Kiểm tra tự động (xem mục 3).
    pdf-figures.mjs          Quét/render/cắt hình từ PDF (xem mục 5).
    figures.json             Ánh xạ hình đã duyệt vào mục từ (xem mục 5).
  _work/                     File trung gian (render trang PDF, bung docx...). KHÔNG commit.
  site/                      App VitePress (Root Directory khi deploy).
    package.json             Deps web (vitepress, katex).
    vercel.json              Khai báo outputDirectory cho Vercel (xem mục 7).
    index.md                 Trang tra từ (<DictSearch />).
    guide.md                 Trang hướng dẫn (dùng khối <Parallel>).
    public/
      data/entries.json      Dữ liệu đã convert (xem mục 2). Commit để chạy offline.
      img/                   Ảnh từ điển (local). Commit.
      vendor/katex/          CSS + font KaTeX (do convert tự copy). Commit.
      manifest.webmanifest   Khai báo PWA (tên, icon, màu). Commit.
      sw.js                  Service Worker cache offline-first. Commit. CACHE_NAME do postbuild đóng dấu tự động mỗi lần build (xem PWA_UPDATE_RULE.md), không sửa tay.
      offline.html           Trang dự phòng khi ngoại tuyến. Commit.
      icons/                 Icon PWA (svg + png 32/192/512/maskable + apple-touch). Commit.
    .vitepress/
      config.mts             Title/nav/search/srcExclude (xem mục 6).
      theme/                 Giao diện: xem mục 6.
```

**Không bao giờ commit**: `node_modules/`, `dist`, `cache`, `_work/`, file PDF/docx sách gốc (bản quyền), log lỗi tạm (`error.txt`...), file lạ ở gốc repo (`.claude`, `.envrc`, `.gemini`, `.mcp.json`...). File `package-lock.json`: nên commit để build tái lập (nếu đã bỏ sót thì thêm sau cũng được). Chi tiết xem mục 10.

---

## 2. Chuyển đổi XML -> JSON (`npm run convert`)

Chạy từ `site/`: `npm run convert` (gọi `_tools/lexonomy-to-json.mjs`). Đọc kỹ bảng stats sau mỗi lần chạy, đừng chỉ xem có lỗi hay không.

### 2.1. Cấu trúc XML thường gặp (chuẩn Lexonomy)

- `<entry lxnm:id="...">` > `<headword>` + `<definition>` > `<line>` > văn bản + `<b>`/`<i>`/`<bi>`.
- Chuẩn: 3 dòng = nghĩa Anh, dòng trống, nghĩa Việt. Luôn có ngoại lệ:
  - Mục **flat** (không bọc `<line>`): tách ở thẻ `<b>` thứ hai (thẻ đầu = headword Anh).
  - Mục **nhiều đoạn** (ví dụ 7–19 dòng): không tách ở dòng trống đầu tiên mà **phân loại từng đoạn theo ngôn ngữ** (đoạn có >= 2 ký tự có dấu Việt -> Việt, còn lại -> Anh). Quy tắc này xử lý được cả mục gộp 2 từ trong 1 entry.
- Lấy `lxnm:id` làm định danh chuẩn (headword có thể trùng nhau khi khác hoa/thường).
- `<b>`/`<i>` hay bị tách từng từ: bộ convert tự gộp thẻ cùng loại nằm cạnh nhau (xem chỉ số `merges`).

### 2.2. Tham chiếu chéo (link bấm được giữa các mục từ)

- Dấu `*từ` trong nguồn -> link tới mục từ khớp dài nhất (thử 6 từ về 1 từ).
- Nới lỏng theo thứ tự: khớp nguyên dạng -> trừ `s` số nhiều (`*vegans` -> `vegan`) -> tiền tố duy nhất (`*Rhesus` -> `Rhesus factor`).
- Dạng `See X` / `Xem X` (toàn bộ phần còn lại phải khớp đúng 1 headword) cũng được link.
- `unmatched` còn vài trăm là **bình thường** (tên riêng, động từ... không phải headword): dấu `*` được bỏ, chữ giữ nguyên.

### 2.3. Công thức toán (render sẵn bằng KaTeX, web chạy offline 100%)

- Nguồn viết LaTeX trong `$...$` / `$$...$$`. Convert render sẵn ra HTML, copy CSS + font vào `public/vendor/katex/`.
- Chuẩn hóa trước khi render: gộp khoảng trắng, sửa `\\frac` (2 sổ) thành `\frac`, bóc `\[...\]` bị bọc nhầm trong `$...$`.
- Công thức lẫn chữ Việt trong `\text{...}` (font KaTeX thiếu glyph Việt): tạm thay bằng placeholder ASCII, render xong thế chữ Việt trở lại.
- Mục tiêu: `rendered = total`, `raw = 0`, `katexErrors = 0`, `bare LaTeX = 0`. Ký hiệu tiền tệ (`US$27`) không phải công thức, giữ nguyên.

### 2.4. Ảnh và hình minh họa

- Thẻ `<image>` chứa sẵn trong XML: tải về `public/img/`, lưu local; mạng chập chờn thì dùng lại file đã tải (`reuse local image`).
- Hình lấy thêm từ PDF: khai báo trong `_tools/figures.json`, convert tự chèn (xem mục 5).
- Chỉ số cần đạt: `missing viTerm = 0`, `empty EN/VI = 0`, `figures missed = 0`.
- Cảnh báo `long VI without diacritics` (> 150 ký tự Việt mà không dấu nào): kiểm tra ngay, thường là tách sai. Mục VI ngắn kiểu `Xem ...` không dấu là bình thường.

---

## 3. Kiểm tra tự động (`npm run check`)

Chạy `_tools/check-dict.mjs` sau mỗi lần convert. Tất cả phải PASS mới được build. Ba nhóm kiểm tra:

1. **Toàn vẹn dữ liệu**: số mục khớp XML, không trùng id, không rỗng headword/EN/VI, không sót dấu `*`, không lỗi KaTeX, hình đã chèn đủ 2 phía + file tồn tại, không còn chữ công thức lỗi (`ÍỊ...`).
2. **Hồi quy cho mục đặc biệt**: mỗi từ điển mới phải thêm assert cho các mục đã từng lỗi (mục nhiều đoạn tách đúng phía, mục có ảnh, mục `See X` được link...).
3. **Hành vi tìm kiếm** (chạy đúng thư viện web dùng): khớp tiền tố Anh, khớp không dấu Việt (`ruong bo` -> `ruồng bỏ`), duyệt đủ chữ cái, highlight giữ được dấu.

---

## 4. Rà soát công thức (làm 1 lần cho mỗi từ điển mới)

1. Đếm mục chứa `$` trong XML, đối chiếu với mục có `katex` trong JSON. Chênh lệch = tiền tệ (`US$...`, bỏ qua) hoặc công thức hỏng (sửa).
2. Đếm mục chứa `\` + chữ cái (lệnh LaTeX): tất cả phải nằm trong công thức đã render.
3. Mở docx (nếu có) kiểm tra `oMath` (phương trình Word) và đếm `$`: nếu docx không có gì thêm thì XML đã đủ, không mất công thức.
4. Quy tắc hiển thị: công thức chữ (fraction, H, Gini...) ưu tiên KaTeX vì sắc nét + tìm được; chỉ dùng ảnh khi công thức là bảng/hình vẽ (ví dụ ma trận Haddon).

---

## 5. Lấy hình từ PDF/DOCX (`_tools/pdf-figures.mjs`)

Cài 1 lần trong `_tools/`: `npm install` (pdfjs-dist + canvas). Các lệnh chạy từ `site/`:

```
node ..\_tools\pdf-figures.mjs scan              # tìm caption Figure/Table trong toàn PDF
node ..\_tools\pdf-figures.mjs images            # liệt kê trang có ảnh raster
node ..\_tools\pdf-figures.mjs vectors           # liệt kê trang vẽ vector dày (tham khảo)
node ..\_tools\pdf-figures.mjs render 27,407     # render các trang ra _work/pages/
node ..\_tools\pdf-figures.mjs crop              # cắt hình theo _tools/figures.json
```

Quy trình chuẩn:

1. **Tìm**: chạy `scan` + `images`. PDF từ điển thật thường chỉ có vài hình, đều là ảnh raster, không có caption đánh số.
2. **Đối chiếu docx** (nếu có): bung `word/media/` xem ảnh nhúng; đọc ngữ cảnh quanh từng `<w:drawing>` để biết ảnh thuộc mục nào (thứ tự trong docx đôi khi lệch, phải đối chiếu với trang PDF render).
3. **Render trang chứa hình** ở tỉ lệ 2.0, **mở ảnh xem** từng trang để xác định hình thuộc mục từ nào.
4. **Cắt từ PDF** (sắc hơn ảnh nhúng trong docx). Vòng lặp bắt buộc: cắt thử -> mở xem -> chỉnh khung `box` -> cắt lại, đến khi hình sạch lề.
5. **Bỏ qua** hình đã có bản KaTeX đẹp hơn (ví dụ công thức fraction đã render từ LaTeX).
6. Khai báo vào `_tools/figures.json`, mỗi hình một object:
   - `id` (lxnm:id), `hw`, `file` (`fig-<id>.png`), `alt` tiếng Anh mô tả hình.
   - `page` + `box [x, y, w, h]` (pixel trên ảnh render tỉ lệ 2.0) để cắt lại khi cần.
   - Vị trí chèn: `"placement": "append"` (cuối mục, cả 2 phía) hoặc `enReplace`/`viReplace` `[đầu, cuối]` để thay đúng đoạn chữ (dùng khi nguồn có chữ công thức lỗi cần thay bằng hình).
7. Chạy lại `convert` + `check`: `figures placed` phải bằng 2 × số hình, `missed = 0`.

---

## 6. Web tra cứu (VitePress) — giữ nguyên khung, đổi ruột

Copy nguyên thư mục `site/.vitepress/theme/` sang từ điển mới, chỉ đổi chuỗi tên trong `config.mts` (title/description/siteTitle), `index.md`, `guide.md`.

- **Gạt VI | EN trên Nav** (`LanguageToggle` + `useBilingualMode`, lưu localStorage): vừa đổi ngôn ngữ hiển thị, vừa đảo chiều tìm kiếm. Không làm chế độ 2 cột.
- **Mỗi mục từ là 1 khối `Parallel` 1 cột**: nút `+EN/+VI` và nhấp đúp để mở ngôn ngữ thứ hai ngay dưới. Tham chiếu trong bài bấm là nhảy tới mục từ.
- **Ô tra từ `DictSearch`**: tìm không dấu (`ruong` ra `ruồng`), khớp chuỗi con (không bắt buộc gõ từ đầu), xếp hạng khớp chuẩn > đầu từ > đầu chữ > trong từ > trong nội dung; dải A–Z duyệt theo chiều đang tra; URL `?q=&id=` chia sẻ được; phím Enter/mũi tên/Esc.
- **Bố cục**: nội dung full-width; cụm tìm kiếm + chữ cái ghim dưới Nav trên mọi thiết bị (tầng/z-index theo `NAVIGATION_RULE.md`).
- **Cấu hình**: `cleanUrls: true`, CSS KaTeX local trong `head`, `srcExclude` file rule, `outline: false`. KHÔNG bật `search` của VitePress (ô tìm kiếm trên Nav chỉ tìm được trang tĩnh, gây nhầm với ô tra từ điển — ô tra từ duy nhất là `DictSearch` trong trang).
- Logic tìm kiếm thuần JS nằm ở `theme/lib/dictSearch.mjs` để script kiểm tra dùng chung, không duplicate.
- **Theme xanh y tế sáng** (lấy tinh thần từ huph.edu.vn): chỉ dùng giao diện sáng (`appearance: false`, không nút đổi tối/sáng, xóa nhánh `.dark`), màu chính `#0066cc` / `#0053a6` / `#003f7d`, nền trắng + mảng xanh nhạt `#f0f6fd` / `#e3eefb`, tiêu đề h1 xanh. Mọi điểm nhấn (link, nút gạt VI/EN, highlight, chữ cái đang chọn) ăn theo biến `--vp-c-brand-*` nên đổi 1 chỗ là đổi cả web; thẻ `theme-color` đồng bộ `#0066cc`.
- **PWA cài được như app**: `config.mts` khai báo manifest + icon trong `head`, script đầu trang hứng `beforeinstallprompt`; component `PwaInstall` (gắn ở slot `layout-bottom`) hiện nút `Cài app` ngay lần đầu vào web — bấm là gọi `prompt()` cài 1 chạm (trình duyệt không hỗ trợ thì mở bảng hướng dẫn, có bản iOS riêng), nút × ẩn 7 ngày, cập nhật ngầm không toast theo PWA_UPDATE_RULE.md (worker mới tự kích hoạt, tab ẩn tự tải lại); `sw.js` cache offline-first (precache shell + `entries.json`, cache-first cho `/assets/` `/data/` `/img/` `/icons/` `/vendor/`, network-first cho trang HTML, rớt về `offline.html`); `vercel.json` gắn header cho `/sw.js` (không cache) và manifest (đúng Content-Type).

---

## 7. Triển khai Vercel dùng cá nhân

1. Trên Vercel: Import repo, **Root Directory = `site`**, giữ Build Command `npm run build` (file `site/vercel.json` đã khai báo `outputDirectory: .vitepress/dist`).
2. Lỗi `STATIC_BUILD_NO_OUT_DIR` = thiếu/sai `outputDirectory`, kiểm tra `vercel.json`.
3. Riêng tư: Project Settings -> Deployment Protection -> bật Vercel Authentication cho Production (miễn phí, khách phải đăng nhập mới xem được). Repo GitHub để Private.
4. Mỗi lần Lexonomy export mới: chép đè XML -> `npm run convert` -> `npm run check` -> commit + push, Vercel tự build lại.

---

## 8. Checklist chạy 1 từ điển mới (làm theo thứ tự)

1. [ ] Copy khung repo, đặt XML + PDF/docx vào chỗ, sửa tên trong `config.mts`/`index.md`/`guide.md`.
2. [ ] `npm install` trong `site/` và `_tools/`.
3. [ ] `npm run convert`, đọc stats, sửa đến khi các chỉ số mục 2.4 đạt.
4. [ ] Rà công thức theo mục 4.
5. [ ] Lấy hình theo mục 5, chạy lại convert + check.
6. [ ] Thêm regression guard cho mục đặc biệt của từ điển này vào `check-dict.mjs`.
7. [ ] `npm run build`, kiểm tra dist có đủ entries.json/ảnh/font, bundle chứa component tra từ.
8. [ ] Commit theo mục 10 (điểm danh từng file, không `add` bừa) + push + dựng Vercel theo mục 7.

---

## 9. Bẫy thường gặp (đọc trước khi debug)

- **PowerShell**: tuyệt đối không để ký tự `$` trong lệnh (kể cả trong nháy đơn) — thay bằng `String.fromCharCode(36)`; không dùng `&&`/`||`, nối lệnh bằng `;`; đường dẫn có dấu cách phải bọc nháy.
- **Môi trường chạy**: không bind được port (serve/preview sẽ lỗi `EACCES`, chỉ build + kiểm tra file tĩnh); không ghi được `$env:TEMP` (viết file tạm vào `_work/` trong repo); không push GitHub trực tiếp được (agent chuẩn bị commit, user tự `push`).
- **Dữ liệu**: mục VI ngắn `Xem ...` không dấu là bình thường; trùng headword thì id mới là chuẩn; mục gộp 2 từ trong 1 entry phải tách theo ngôn ngữ từng đoạn; `*đánh dấu` không khớp headword nào thì bỏ dấu là đúng.
- **Công thức**: nguồn hay gấp đôi sổ chéo (`\\frac`) lẫn với đơn (`\frac`) — chuẩn hóa hết; chữ Việt trong `\text{}` phải đi đường placeholder, render thẳng sẽ mất chữ.
- **Hình**: host ảnh remote hay timeout — tải 1 lần rồi reuse file local; ảnh docx nhúng thường mờ hơn cắt từ PDF; thứ tự ảnh trong docx có thể lệch khỏi mục từ, luôn đối chiếu với trang PDF render.

---

## 10. Quy tắc commit (chỉ add đúng file)

Nguyên tắc: **không bao giờ `git add .` / `git add -A`**. Mỗi lần commit làm đúng 3 bước: `status` -> `add` từng file -> soát `diff --cached` rồi mới commit.

1. **Nhìn trước khi add**: chạy `git status --short`, đối chiếu từng dòng với bảng dưới.
2. **Add điểm danh từng file**: `git add -- <file1> <file2> ...` (liệt kê đúng file mình sửa, ví dụ theo từng loại việc):
   - Cập nhật dữ liệu: `phdict.xml`, `site/public/data/entries.json`, file ảnh mới trong `site/public/img/`, `_tools/figures.json` (nếu đổi). Lưu ý `entries.json` + ảnh + font tuy do convert sinh ra nhưng **phải commit** để web chạy offline.
   - Sửa web/theme: file cụ thể trong `site/.vitepress/`, `site/*.md`, `site/vercel.json`, `site/public/` (manifest, `sw.js`, `offline.html`, icon...).
   - Sửa tool kiểm tra: `_tools/lexonomy-to-json.mjs`, `_tools/check-dict.mjs`, `_tools/pdf-figures.mjs`.
   - Sửa tài liệu: `BILINGUAL_DICT_RULE.md`, `NAVIGATION_RULE.md`, `PWA_UPDATE_RULE.md`.
   - Khóa phiên bản (làm 1 lần nếu còn thiếu): `site/package-lock.json`, `_tools/package-lock.json`.
3. **Soát trước khi commit**: `git diff --cached --stat` phải **chỉ** chứa file đã điểm danh; thấy file lạ là dừng lại kiểm tra, không commit bừa. Message ngắn gọn tiếng Anh một dòng theo kiểu các commit cũ. Agent chuẩn bị commit, user tự `push` (môi trường agent không push được).

**Không commit** (thấy trong `status` thì cứ để đó, không add, không xóa): `node_modules/`, `site/.vitepress/dist/`, mọi thư mục `cache/` + `.npm-cache/`, `_work/` (file tạm, script kiểm tra dùng 1 lần), PDF/docx sách gốc, `error.txt` và log tạm, file lạ ở gốc repo (`.claude`, `.envrc`, `.gemini`, `.mcp.json`...).
