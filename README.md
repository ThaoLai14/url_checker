# 🔗 URL Checker

Công cụ **client-side only** kiểm tra một hoặc nhiều URL còn **sống** hay đã **chết**, kèm báo cáo chuyên nghiệp. Không cần backend, không cài đặt, chạy được cả offline.

## Tính năng

- ✅ Kiểm tra hàng loạt URL (dán trực tiếp hoặc tải file `.txt`).
- ⚡ Kiểm tra song song (điều chỉnh số kết nối đồng thời & timeout).
- 📊 Tổng quan trực quan: biểu đồ donut, tỉ lệ sống, thanh tiến trình.
- 🔍 Lọc kết quả theo Sống / Chết / Không rõ.
- ⬇️ Xuất báo cáo **HTML** (đẹp, tự chứa), **CSV**, **JSON**.
- 🔒 100% chạy trong trình duyệt — dữ liệu không rời khỏi máy bạn.

## Cách dùng

1. Mở `index.html` bằng trình duyệt (double-click là được).
2. Dán danh sách URL (mỗi dòng một URL) hoặc bấm **Dùng ví dụ**.
3. Bấm **🚀 Bắt đầu kiểm tra** (hoặc `Ctrl/Cmd + Enter`).
4. Xem kết quả và bấm xuất báo cáo nếu cần.

## Lưu ý kỹ thuật (quan trọng)

Vì chạy hoàn toàn phía client, trình duyệt bị giới hạn bởi **CORS**:

- **Mặc định (no-cors):** phát hiện được URL *kết nối được* (sống) hay *không kết nối được* (chết — DNS lỗi, từ chối kết nối, timeout). **Không đọc được mã HTTP thật** (ví dụ một trang trả về 404 vẫn có thể hiện là "sống" vì server vẫn phản hồi).
- **Có CORS proxy (tùy chọn):** điền proxy ở phần *Tùy chọn nâng cao* để lấy **đúng mã HTTP** (2xx/3xx = sống, 4xx/5xx = chết). Ví dụ proxy công khai:
  - `https://corsproxy.io/?url=`
  - `https://api.allorigins.win/raw?url=`

  > Proxy công khai không đảm bảo ổn định/riêng tư. Với môi trường nghiêm túc, hãy tự dựng proxy riêng.

## 🚀 Host miễn phí — Khuyến nghị: **Cloudflare Pages**

Đây là static site nên host cực dễ và miễn phí. **Lựa chọn tốt nhất: [Cloudflare Pages](https://pages.cloudflare.com/)** — băng thông không giới hạn, CDN toàn cầu, HTTPS tự động, miễn phí.

### Cách nhanh nhất (kéo–thả, không cần Git)

1. Đăng nhập [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
2. Kéo–thả cả thư mục `url_checker` (gồm `index.html`, `styles.css`, `app.js`).
3. Bấm **Deploy**. Site sẽ có địa chỉ dạng `https://<ten-du-an>.pages.dev`.

### Qua Git (tự động deploy khi push)

1. Đẩy thư mục này lên một repo GitHub.
2. Cloudflare Pages → **Connect to Git** → chọn repo.
3. Build command: *để trống*. Output directory: `/` (thư mục gốc). → **Deploy**.

### Các lựa chọn miễn phí thay thế

| Dịch vụ | Ưu điểm |
|---|---|
| **GitHub Pages** | Miễn phí, gắn liền GitHub. Bật ở *Settings → Pages*. |
| **Netlify** | Kéo–thả tại app.netlify.com/drop, deploy tức thì. |
| **Vercel** | Nhập repo, tự nhận static, domain `.vercel.app`. |

## Cấu trúc

```
url_checker/
├── index.html   # Giao diện
├── styles.css   # Giao diện & theme
├── app.js       # Logic kiểm tra + xuất báo cáo
└── README.md
```
