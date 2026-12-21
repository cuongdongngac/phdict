# RULE — Ghim thanh điều hướng + cụm tra từ (VitePress)

Rule dùng chung cho các web từ điển song ngữ. Đọc kèm `BILINGUAL_DICT_RULE.md`.
Chép từ từ điển Kinh tế, chỉnh cho xã hội học: khung đọc cũng cuộn local
(nguyên bản Kinh tế để khung đọc desktop cuộn theo trang).

## 1. Nguyên tắc tầng (z-index)

- Nav của VitePress (`.VPNav`) luôn ở tầng cao nhất, `position: fixed`, không bị thanh tìm kiếm đè.
- Thanh tìm kiếm (`.dict-sticky`: ô nhập từ + dải chữ cái A–Z) ghim ngay dưới Nav
  bằng `position: sticky; top: var(--vp-nav-height)`, nền đặc.
- Cả hai khung bên dưới đều cuộn local, không cuộn theo trang:
  `.dict-results` (danh sách kết quả, gọn — tối đa 56vh desktop) và
  `.dict-detail` (khung đọc, tối đa `100dvh - Nav - 210px` desktop).
  Mỗi khung `overflow-y: auto` + `overscroll-behavior: contain`.
- Không dùng `position: fixed` cho các khung (tránh lệch trên mobile khi thanh địa chỉ co giãn).

## 2. Bố cục

- Nội dung full-bleed hết màn hình (bỏ mọi `max-width` của `.container`/`.content`/`.content-container`), desktop lẫn mobile; ẩn `outline` trang tra từ.
- Thanh tìm kiếm full-width ghim trên cùng; bên dưới chia 2 cột:
  danh sách kết quả trái (tối đa 460px) và khung đọc phải.
- Nút gạt VI/EN chỉ có **một chỗ duy nhất** trên thanh Nav (slot `nav-bar-content-after`),
  không đặt thêm cạnh ô tìm kiếm. Nút này chỉ định hướng bắt đầu tra (VI→EN hay EN→VI):
  vừa đổi ngôn ngữ hiển thị, vừa đảo chiều tìm kiếm.
- Dải chữ cái một hàng cuộn ngang trên desktop (giữ chiều cao thanh tìm kiếm ổn định);
  mobile cho xuống hàng nhưng giới hạn ~2 hàng, cuộn dọc trong dải (hé nửa hàng
  tiếp theo + thanh cuộn mảnh để báo còn chữ).
- Mobile (<=900px) là app shell: `.dict-search` cao đúng `100dvh` trừ Nav
  (trang tra từ gọn hero, ẩn tagline — giới hạn bằng `:has(.dict-search)` để
  trang hướng dẫn vẫn cuộn thường); thanh tìm kiếm + danh sách kết quả
  (tối đa 38%) + khung đọc chia nhau chiều cao, mỗi khung cuộn riêng
  (`overscroll-behavior: contain`).
- Chống tràn màn hình hẹp: từ dài trong kết quả và bài đọc được ngắt (`overflow-wrap`),
  công thức KaTeX khối cuộn ngang trong khung.

## 3. Hành vi

- Gõ là lọc ngay (debounce ~120ms); Enter nhảy tới mục đầu tiên; Esc xóa ô nhập;
  mũi tên lên/xuống di chuyển giữa các kết quả (kẹp biên, không xoay vòng).
- Chọn mục mới thì khung đọc cuộn về đầu (`scrollTo({ top: 0 })`); khung kết quả giữ nguyên vị trí.
- URL `?q=` + `?l=` + `?id=` phản ánh trạng thái tra cứu, chia sẻ được; tải lại trang giữ nguyên kết quả.
- Nhấp đúp (hoặc nút `+EN/+VI`) mở ngôn ngữ thứ hai ngay dưới mục từ đang đọc.
