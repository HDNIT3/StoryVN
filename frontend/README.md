# StoryVN Frontend

Giao diện Next.js sử dụng App Router, React và TypeScript. Xem [hướng dẫn cài đặt](../README.md) để cấu hình API và chạy backend.

Chạy trong thư mục `frontend` sau khi đã tạo file `.env` theo mẫu.

```bash
npm ci
npm run dev
```

Mở [localhost:3000](http://localhost:3000). Với cấu hình mặc định, `NEXT_PUBLIC_API_URL` là `http://localhost:3001/api`.

| Lệnh | Chức năng |
|---|---|
| `npm run lint` | Kiểm tra mã bằng ESLint |
| `npm run build` | Tạo bản production, cần kết nối Google Fonts |
| `npm run start` | Chạy bản đã build |

## Kiểm thử giao diện

Chạy từ **thư mục gốc** sau khi cài phụ thuộc của cả frontend và backend. Bộ test dùng Vite của backend và Chromium qua Playwright.

```powershell
npm install --prefix .quality/tools --no-save playwright@1.61.1
node .quality/tools/node_modules/playwright/cli.js install chromium
node --test --test-concurrency=1 "frontend/test/*.test.mjs"
```

Nếu đã có Chromium, có thể đặt `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` trỏ tới file thực thi thay cho bước tải trình duyệt.
