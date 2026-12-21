# NAVIGATION RULE — Ghim cố định toàn bộ thanh điều hướng trên Mobile & App PWA (VitePress)

> **Rule bổ sung độc lập (drop-in)** dùng kèm `BILINGUAL_BOOK_RULE.md` hoặc `SINGLE_LANG_BOOK_RULE.md` mà **không cần chỉnh sửa file rule chính**. Khi áp dụng vào một dự án sách mới hoặc nâng cấp dự án cũ, chỉ cần đưa kèm file `NAVIGATION_RULE.md` này: mọi quy tắc về bố cục thanh điều hướng trên màn hình `< 960px` trong file này sẽ **ưu tiên ghi đè** cách đặt `ChapterNav` ở slot `doc-before`.

---

## 1. Vấn đề cần giải quyết

Trong cấu hình VitePress mặc định và rule nền cũ:
- Bản desktop (`>= 960px`) đặt `ChapterNav` trong `VPNavBar` (`position: fixed`) nên thanh chọn chương luôn dính trên đỉnh.
- Bản mobile / tablet / App PWA (`< 960px`) ẩn `.ch-nav--desktop` và đặt `ChapterNav ({ mobile: true })` vào slot `doc-before` (nằm trong luồng bài viết `.VPDoc`, `position: static`).
- Hệ quả:
  1. Khi kéo nội dung bài học xuống trên điện thoại/iPad, **thanh chọn chương bị trôi khuất lên trên** — người đọc phải cuộn ngược lên đầu trang mới chuyển chương được.
  2. Ở **Trang chủ** (`index.md`, `layout: home` không dùng `VPDoc`), thanh chọn chương **không hiển thị** trên mobile.

---

## 2. Kiến trúc chuẩn — Xếp tầng điều hướng cố định (`<= 959px`)

Trên màn hình `< 960px` (Mobile, Tablet, PWA `standalone`), toàn bộ cụm điều hướng được ghim cố định gọn gàng theo đúng thứ tự tầng và `z-index`:

| Tầng | Phần tử | Vị trí (`position`) | Tọa độ `top` | Chiều cao | `z-index` |
|---|---|---|---|---|---|
| 1. Thanh đỉnh | `.VPNav` | `fixed` | `0` | `var(--vp-nav-height) + safe-area-top` | `30` (`--vp-z-index-nav`) |
| 2. Dải chọn chương | `.ch-nav--mobile` | `fixed` | `calc(var(--vp-nav-height) + safe-area-top)` | `var(--ch-nav-mobile-height)` (`44px`; `50px` khi song ngữ `both`) | `25` |
| 3. Mục lục cục bộ | `.VPLocalNav` | `sticky` | `calc(var(--vp-nav-height) + var(--ch-nav-mobile-height) + safe-area-top)` | `~47px` (tự ẩn ở `layout: home`) | `20` (`--vp-z-index-local-nav`) |
| 4. Nội dung trang | `.VPContent` | Luồng thường | `padding-top: calc(var(--vp-nav-height) + var(--ch-nav-mobile-height) + safe-area-top)` | Tự động | Mặc định |

### Bảo đảm không xung đột lớp phủ (Overlay)
- **Menu Hamburger (`.VPNavScreen`)**: Nằm bên trong `.VPNav` (`z-index: 30`), nên khi mở ra sẽ phủ gọn lên trên `.ch-nav--mobile` (`25`) và `.VPLocalNav` (`20`).
- **Sidebar Drawer (`.VPSidebar` + `.VPBackdrop`)**: Có `z-index: 60` / `50`, luôn nằm trên cùng.
- **Dropdown "Trên trang này" (`.VPLocalNavOutlineDropdown .items`)**: Xổ xuống dưới `.VPLocalNav`, không bị `.ch-nav--mobile` che và được giới hạn `max-height` theo `100dvh` để không tràn đáy màn hình.
- **Trang chủ (`layout: home`)**: Không có `.VPLocalNav`, nhưng nhờ `.ch-nav--mobile` đặt trong slot `layout-top` và `.VPContent` có `padding-top` đúng bằng tổng chiều cao `.VPNav + .ch-nav--mobile`, trang chủ vẫn có thanh chọn chương ghim sẵn và không bị che mất phần đầu Hero.

---

## 3. Quy chuẩn triển khai (5 bước áp dụng)

### Bước 1: Đặt `ChapterNav` mobile ở slot `layout-top` (`.vitepress/theme/index.ts`)
Đưa `h(ChapterNav, { mobile: true })` lên slot `'layout-top'` và **xóa** khỏi slot `'doc-before'`:

```ts
Layout() {
  return h(DefaultTheme.Layout, null, {
    'layout-top': () => [
      h(SidebarToggle),
      // (nếu là sách song ngữ: h(BilingualHeadings),)
      h(ChapterNav, { mobile: true }),
      h(PwaInstall)
    ],
    'nav-bar-content-before': () => h(ChapterNav),
    'nav-bar-content-after': () => [
      // (nếu là sách song ngữ: h(LanguageToggle), h(FigLangControl, ...))
    ]
  })
}
```

### Bước 2: Ghim `.ch-nav--mobile` & cuộn ngang an toàn (`.vitepress/theme/components/ChapterNav.vue`)
1. **Không dùng `activeEl.scrollIntoView(...)`** vì trên iOS Safari/mobile có thể vô tình đẩy lệch `window.scrollY` khi phần tử nằm trong thanh `position: fixed`. Dùng `el.scrollBy(...)` chỉ cuộn nội bộ thanh ngang `.ch-strip`:

```ts
function scrollActiveIntoView() {
  nextTick(() => {
    const el = scroller.value
    if (!el || el.clientWidth === 0) return
    const activeEl = el.querySelector<HTMLElement>('.ch-pill.active')
    if (activeEl) {
      const elRect = el.getBoundingClientRect()
      const itemRect = activeEl.getBoundingClientRect()
      if (itemRect.left < elRect.left) {
        el.scrollBy({ left: itemRect.left - elRect.left - 12, behavior: 'smooth' })
      } else if (itemRect.right > elRect.right) {
        el.scrollBy({ left: itemRect.right - elRect.right + 12, behavior: 'smooth' })
      }
    }
    updateArrows()
  })
}
```

2. **Style `.ch-nav--mobile` và `.ch-strip`**:

```css
.ch-nav--mobile {
  display: none;
  position: fixed;
  top: calc(var(--vp-nav-height) + env(safe-area-inset-top, 0px));
  left: 0;
  right: 0;
  z-index: 25;
  width: 100%;
  height: var(--ch-nav-mobile-height, 44px);
  margin: 0;
  padding: 0 calc(10px + env(safe-area-inset-right, 0px)) 0 calc(10px + env(safe-area-inset-left, 0px));
  background-color: var(--vp-c-bg);
  border-bottom: 1px solid var(--vp-c-gutter);
  box-sizing: border-box;
}

@media (max-width: 959px) {
  .ch-nav--desktop {
    display: none;
  }
  .ch-nav--mobile {
    display: flex;
  }
}

.ch-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 auto;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  -webkit-overflow-scrolling: touch;
  scroll-behavior: smooth;
  scrollbar-width: none;
  -ms-overflow-style: none;
  padding: 2px 0;
}
```

### Bước 3: Đồng bộ khoảng đệm & `scroll-margin-top` (`.vitepress/theme/custom.css`)

```css
/* Pin top navigation bar & mobile chapter strip on Mobile / Tablet / Installed PWA App (< 960px) */
:root {
  --ch-nav-mobile-height: 44px;
}
/* Dành cho dự án song ngữ khi chế độ 2 cột (pills 2 dòng cao hơn) */
html[data-bilingual-mode="both"] {
  --ch-nav-mobile-height: 50px;
}

@media (max-width: 959px) {
  .VPNav {
    position: fixed !important;
    top: 0 !important;
    left: 0;
    right: 0;
    width: 100%;
    padding-top: env(safe-area-inset-top, 0px);
    background-color: var(--vp-c-bg) !important;
    border-bottom: 1px solid var(--vp-c-gutter);
  }
  .VPNavBar {
    background-color: var(--vp-c-bg) !important;
  }
  .VPContent {
    padding-top: calc(
      var(--vp-nav-height) + var(--ch-nav-mobile-height) + env(safe-area-inset-top, 0px)
    ) !important;
  }
  .VPLocalNav {
    top: calc(
      var(--vp-nav-height) + var(--ch-nav-mobile-height) + env(safe-area-inset-top, 0px)
    ) !important;
  }
  .VPLocalNavOutlineDropdown .items {
    max-height: calc(
      100dvh - var(--vp-nav-height) - var(--ch-nav-mobile-height) - env(safe-area-inset-top, 0px) - 72px
    ) !important;
  }
  .VPNavScreen {
    top: calc(var(--vp-nav-height) + env(safe-area-inset-top, 0px)) !important;
  }
  .VPSidebar {
    padding-top: calc(var(--vp-nav-height) + env(safe-area-inset-top, 0px) + 16px) !important;
  }
  figure[id],
  .vp-doc h1[id],
  .vp-doc h2[id],
  .vp-doc h3[id],
  .vp-doc h4[id] {
    scroll-margin-top: calc(
      var(--vp-nav-height) + var(--ch-nav-mobile-height) + env(safe-area-inset-top, 0px) + 58px
    );
  }
}
```

### Bước 4: Cập nhật neo cuộn Zero Scroll Jump *(chỉ cho dự án song ngữ có `useBilingualMode.ts`)*
Trong `.vitepress/theme/composables/useBilingualMode.ts`, hàm `getAnchorLine()` phải đo thêm `.ch-nav--mobile`:

```ts
function getAnchorLine(): number {
  if (typeof document === 'undefined') return 72
  let offset = 12
  for (const selector of ['.VPNav', '.ch-nav--mobile', '.VPLocalNav']) {
    const el = document.querySelector<HTMLElement>(selector)
    if (!el) continue
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.height > 0 && r.bottom > 0 && r.top >= -1) {
      offset = Math.max(offset, r.bottom + 8)
    }
  }
  return offset
}
```

### Bước 5: Cấu hình loại trừ build & làm mới cache PWA
1. Thêm `'NAVIGATION_RULE.md'` vào `srcExclude` trong `.vitepress/config.mts` để VitePress không biên dịch file rule thành trang web.
2. Nếu dự án đã deploy PWA và có người dùng cài sẵn App trên điện thoại, **tăng `CACHE_VERSION`** trong `public/sw.js` (vd. `v1` → `v2`) để App tự nhận bản cập nhật CSS/JS mới.

---

## 4. Checklist kiểm tra nhanh sau khi áp dụng

- [ ] **Trang bài học (`layout: doc`, màn hình `< 960px`)**: Cuộn nội dung xuống sâu → cả 3 thanh (`.VPNav`, dải chương `.ch-nav--mobile`, `.VPLocalNav`) đều đứng yên ở trên đỉnh, không bị trôi và không hở khe chữ chạy xuyên qua.
- [ ] **Trang chủ (`layout: home`, màn hình `< 960px`)**: Dải chương `.ch-nav--mobile` hiển thị cố định ngay dưới `.VPNav`, không đè lên tiêu đề Hero.
- [ ] **Vuốt ngang dải chương**: Vuốt mượt bằng tay trên cảm ứng, bấm chương đang chọn tự cuộn ngang vào tầm nhìn mà không làm nhảy vị trí đọc dọc.
- [ ] **Nhảy neo (`#heading`, `#fig-...`, bấm link trong "Trên trang này" / Lightbox `<FigRef>`)**: Tiêu đề hoặc hình đích hiện rõ ngay dưới `.VPLocalNav`, không bị che mất phần đầu.
- [ ] **Đổi chế độ ngôn ngữ (`VI` ↔ `EN` ↔ `2 cột`)** *(nếu song ngữ)*: Dải chương tự co giãn `44px` ↔ `50px`, `.VPLocalNav` dịch khớp ngay lập tức và giữ nguyên đoạn đang đọc (Zero Scroll Jump).
- [ ] **Mở Sidebar (`Mục lục · Menu`), menu Hamburger và dropdown `Trên trang này`**: Lớp phủ hiển thị đúng thứ tự, không bị dải chương cắt ngang.
- [ ] **Desktop (`>= 960px`)**: `.ch-nav--mobile` ẩn hoàn toàn (`display: none`), giao diện desktop không thay đổi.
