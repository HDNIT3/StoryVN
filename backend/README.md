# StoryVN Backend

API NestJS sử dụng MongoDB và Redis. Xem [cấu hình môi trường](../README.md#2-cấu-hình-môi-trường) trước khi chạy.

Chạy trong thư mục `backend` với Node.js và npm.

```bash
npm ci
npm run start:dev
```

API mặc định theo cấu hình mẫu chạy tại [localhost:3001/api](http://localhost:3001/api). Xem [Swagger](http://localhost:3001/api/docs) để tra cứu endpoint.

## Lệnh thường dùng

| Lệnh | Chức năng |
|---|---|
| `npm run lint` | Kiểm tra mã bằng Oxlint |
| `npm test` | Chạy Vitest |
| `npm run test:e2e` | Kiểm thử HTTP |
| `npm run build` | Biên dịch vào thư mục dist |
| `npm run start:prod` | Chạy bản đã biên dịch |

## Kiểm thử

Các bài tích hợp dùng MongoDB tạm. Lần đầu có thể cần tải binary. Chạy trong thư mục `backend` và để trống URI kiểm thử bên ngoài.

```powershell
$env:MONGOMS_VERSION = '8.2.6'
$env:WITHDRAWAL_TEST_MONGODB_URI = ''
npm test -- --maxWorkers=3
npm run test:e2e -- --maxWorkers=2
```

## Sửa lỗi đăng ký `username_1 / username: null`

Schema hiện tại dùng `displayName`, không còn dùng `username`. Database cũ có thể vẫn giữ unique index `username_1`, khiến tài khoản thứ hai không có username bị lỗi E11000.

Chạy từ thư mục `backend` với `MONGODB_URI` của đúng môi trường cần sửa (biến môi trường được ưu tiên hơn `.env`):

```bash
npm run migrate:user-indexes
npm run migrate:user-indexes -- --apply
```

Lệnh đầu chỉ xem trước. Lệnh có `--apply` chỉ gỡ unique index một trường `{ username: 1 }`; không xóa tài khoản, giá trị username cũ, chỉ mục email hoặc chỉ mục ghép. Có thể chạy lại mà không tạo thay đổi thừa. Cần quyền xem/gỡ index trên collection `users`.

Nếu còn cần chuyển URL tác giả cũ sang slug, dùng migration `migrate:author-slugs` riêng sau khi xem trước phạm vi của migration đó.
