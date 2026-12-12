<p align="center">
  <a href="https://story-vn.vercel.app/">
    <img src="./frontend/public/image/story-book.svg" width="88" alt="Biểu tượng quyển sách của StoryVN">
  </a>
</p>

<h1 align="center">StoryVN</h1>

<p align="center">
  Nền tảng đọc và sáng tác truyện chữ tiếng Việt.
  <br>
  Khám phá truyện mới, theo dõi từng chương và xuất bản tác phẩm của bạn.
</p>

<p align="center">
  <a href="https://story-vn.vercel.app/"><img src="https://img.shields.io/badge/Truy_c%E1%BA%ADp_StoryVN-42664D?style=for-the-badge&amp;logo=vercel&amp;logoColor=white" alt="Truy cập StoryVN"></a>
</p>

<p align="center">
  <a href="https://story-vn.vercel.app/truyen"><strong>Kho truyện</strong></a>
  &nbsp; · &nbsp;
  <a href="https://story-vn.vercel.app/bang-xep-hang"><strong>Bảng xếp hạng</strong></a>
  &nbsp; · &nbsp;
  <a href="https://story-vn.vercel.app/tac-gia"><strong>Tác giả</strong></a>
</p>

<a href="https://story-vn.vercel.app/">
  <img src="./assets/storyvn-homepage.jpg" width="100%" alt="Trang chủ StoryVN với truyện nổi bật Thanh Sơn và bảng xếp hạng theo tuần">
</a>

## Trải nghiệm trên StoryVN

| | Tính năng |
|---|---|
| **Độc giả** | Tìm truyện theo thể loại, lưu vào tủ truyện, đọc tiếp từ lịch sử và tùy chỉnh giao diện đọc. |
| **Tác giả** | Soạn chương, lưu nháp, gửi duyệt, xem lịch sử chỉnh sửa và theo dõi doanh thu. |
| **Cộng đồng** | Bình luận từng chương, đánh giá tác phẩm và thảo luận trên diễn đàn. |
| **Kiểm duyệt** | Xét duyệt hồ sơ tác giả, tác phẩm, chương mới và bản chỉnh sửa trước khi công bố. |

## Công nghệ

| Thành phần | Công nghệ sử dụng |
|---|---|
| [Frontend](frontend) | ![Next.js](https://img.shields.io/badge/Next.js_16-171717?style=flat-square&logo=nextdotjs&logoColor=white) ![React](https://img.shields.io/badge/React_19-163746?style=flat-square&logo=react&logoColor=61DAFB) ![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-075985?style=flat-square&logo=tailwindcss&logoColor=white) ![TanStack Query](https://img.shields.io/badge/TanStack_Query-963D2C?style=flat-square&logo=reactquery&logoColor=white) |
| [Backend](backend) | ![Node.js](https://img.shields.io/badge/Node.js_24-356745?style=flat-square&logo=nodedotjs&logoColor=white) ![NestJS](https://img.shields.io/badge/NestJS_12-B91842?style=flat-square&logo=nestjs&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-2863A6?style=flat-square&logo=typescript&logoColor=white) ![Swagger](https://img.shields.io/badge/Swagger-45691C?style=flat-square&logo=swagger&logoColor=white) |
| Dữ liệu | ![MongoDB](https://img.shields.io/badge/MongoDB-216447?style=flat-square&logo=mongodb&logoColor=white) ![Mongoose](https://img.shields.io/badge/Mongoose_9-880000?style=flat-square&logo=mongoose&logoColor=white) ![Redis](https://img.shields.io/badge/Redis-B43124?style=flat-square&logo=redis&logoColor=white) |

## Chạy trên máy cá nhân

Chuẩn bị **Node.js 24**, **npm 11**, **Redis** và **MongoDB** hỗ trợ giao dịch nhiều tài liệu. Có thể dùng MongoDB Atlas hoặc replica set cục bộ. Các lệnh dưới đây dùng PowerShell.

### 1. Tải dự án và cài đặt

```powershell
git clone https://github.com/HDNIT3/StoryVN.git
cd StoryVN

npm ci --prefix backend
npm ci --prefix frontend
```

### 2. Cấu hình môi trường

Từ thư mục gốc, tạo hai file cấu hình nếu chưa có.

```powershell
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
if (!(Test-Path frontend/.env)) { Copy-Item frontend/.env.example frontend/.env }
```

| File | Biến | Giá trị khi chạy cục bộ |
|---|---|---|
| `backend/.env` | `PORT` | `3001` |
| | `APP_URL` | `http://localhost:3001` |
| | `FRONTEND_URL` | `http://localhost:3000` |
| | `MONGODB_URI` | URI của MongoDB dùng cho phát triển, ví dụ `mongodb://127.0.0.1:27017/storyvn_dev?replicaSet=rs0` nếu replica set tên `rs0` |
| | `REDIS_URI` | `redis://127.0.0.1:6379` |
| | `JWT_SECRET`, `JWT_REFRESH_SECRET` | Đặt hai giá trị ngẫu nhiên khác nhau trước khi chạy backend |
| | `UPLOAD_CLOUD` | `false` để lưu ảnh cục bộ |
| `frontend/.env` | `PORT` | `3000` |
| | `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` |
| | `NEXT_PUBLIC_API_URL` | `http://localhost:3001/api` |

Để gửi OTP, cấu hình `MAIL_USER` và `MAIL_PASS` ở backend. Các tích hợp Google, Cloudinary, VNPay và Gemini được cấu hình theo [mẫu backend](backend/.env.example) và [mẫu frontend](frontend/.env.example).

### 3. Khởi động

Mở hai terminal tại thư mục gốc và chạy mỗi lệnh trong một terminal.

| Dịch vụ | Lệnh | Địa chỉ |
|---|---|---|
| Backend | `npm run start:dev --prefix backend` | [API](http://localhost:3001/api) · [Swagger](http://localhost:3001/api/docs) |
| Frontend | `npm run dev --prefix frontend` | [localhost:3000](http://localhost:3000) |

Khi backend hoạt động, `GET /api` trả về `Hello World!`. Với cơ sở dữ liệu mới, danh sách truyện có thể trống.

### 4. Build và chạy bản production

Đặt `NEXT_PUBLIC_API_URL` trước khi build. Next.js cần kết nối tới Google Fonts để tải phông chữ.

```powershell
npm run build --prefix backend
npm run build --prefix frontend
```

Dừng các tiến trình dev rồi chạy `npm run start:prod --prefix backend` và `npm run start --prefix frontend` trong hai terminal riêng.

## Tài liệu phát triển

[Frontend](frontend/README.md) · [Backend và API](backend/README.md) · [Quy ước lập trình](CODING_CONVENTION.md)
