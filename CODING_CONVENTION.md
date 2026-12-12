# StoryVN • Quy ước lập trình

Áp dụng cho mã mới và phần đang bảo trì trong backend và frontend. Khi sửa chức năng, giữ nguyên hợp đồng API và hành vi ngoài phạm vi yêu cầu. Không định dạng lại hàng loạt file không liên quan.

## 1. Phân chia trách nhiệm

| Vị trí | Trách nhiệm | Ví dụ |
|---|---|---|
| backend/src/modules | Mỗi module quản lý một nhóm nghiệp vụ. Controller nhận HTTP, DTO kiểm tra đầu vào, service xử lý quy tắc, schema mô tả dữ liệu | chapters, users |
| backend/src/common | Thành phần dùng chung như bộ lọc ngoại lệ và mã lỗi | HttpExceptionFilter |
| frontend/app | Route, layout và khung trang | /tac-gia |
| frontend/features | View, component, truy vấn và dịch vụ theo chức năng | author/components, author/services |
| frontend/components, frontend/lib | UI và tiện ích dùng chung | lib/utils/chapterWriting.ts |

- Giữ xử lý trạng thái, tính toán giá, quyền sở hữu và chuyển trạng thái ở backend. Frontend kiểm tra sớm và giải thích lỗi gần trường nhập.
- Khi một view phải quản lý cả dữ liệu, điều hướng và nhiều nhánh hiển thị, tách những phần có thể kiểm tra độc lập. Ví dụ danh bạ tác giả tách điều hướng trang thành AuthorPagination.
- Chọn điểm tách theo trách nhiệm. Với hàm có Cognitive Complexity trên 15, rà soát điều kiện lồng nhau và các phần xử lý có thể đặt tên riêng.

## 2. Tên và định dạng

| Thành phần | Quy ước | Ví dụ |
|---|---|---|
| Component, class, DTO, type | PascalCase | PublicAuthorsListView, CreateChapterDto |
| Biến, hàm, phương thức | camelCase, hàm bắt đầu bằng động từ khi phù hợp | selectedStoryId, getAuthorsList |
| Hook, cờ trạng thái | use…, is…, has…, can… | useMyStories, isPending |
| Hằng cấu hình cố định | UPPER_SNAKE_CASE | MAX_CHAPTER_PRICE |
| File NestJS | kebab-case và hậu tố trách nhiệm | create-chapter.dto.ts, chapters.service.ts |
| File React | Tên component và đuôi .tsx | ChapterPricingFields.tsx |
| Test | .spec.ts, .e2e-spec.ts hoặc .test.mjs theo bộ chạy | chapter-writing.e2e-spec.ts |

Dùng UTF-8, thụt hai khoảng trắng, giữ dấu tiếng Việt. Backend theo [Prettier](backend/.prettierrc) với nháy đơn và dấu phẩy cuối. Frontend theo [ESLint](frontend/eslint.config.mjs) và phong cách file hiện tại. Dùng đường dẫn tương đối đuôi .js cho module ESM nội bộ backend, alias @/ cho nguồn frontend khi phù hợp.

## 3. API, dữ liệu và giao diện

1. Khai báo kiểu cho dữ liệu qua ranh giới module. Ưu tiên kiểu cụ thể hoặc unknown kèm kiểm tra. Tránh ép kiểu để che lỗi. Mock phải thể hiện đúng dữ liệu mà test cần.
2. Đặt ràng buộc đầu vào trong DTO, đồng bộ tài liệu Swagger và phản hồi lỗi với HttpExceptionFilter. Không công bố trường nội bộ không cần thiết. Ví dụ chương trả phí nhận giá nguyên từ 1 đến 10.000 xu, miễn phí có giá 0.
3. Với thao tác nhiều bước, xem xét tính nguyên tử và xử lý gửi lặp. Kiểm tra ảnh hưởng đến bản công khai, dữ liệu liên quan và thông báo nếu giao dịch thất bại.
4. Tách trạng thái đang tải, thất bại và thành công rỗng. Không xóa bản nháp nếu lưu lỗi. Khóa trường có thể gây mất thay đổi trong lúc gửi, mở lại sau lỗi và hỗ trợ thử lại.
5. Ưu tiên button, label, fieldset đúng ngữ nghĩa. Kiểm tra bàn phím, trạng thái disabled và bố cục màn hình hẹp khi thay đổi form hoặc phân trang.
6. Đọc cấu hình theo môi trường. Chỉ commit mẫu cấu hình không chứa giá trị riêng. Không ghi mật khẩu, khóa API hoặc dữ liệu cá nhân vào log, ảnh chụp màn hình hay fixture.

## 4. Kiểm thử và review

- Tạo ca tái hiện trước khi sửa lỗi. Kiểm tra luồng hợp lệ, dữ liệu sai, biên, quyền theo vai trò, lỗi lưu và trạng thái sau khi thử lại.
- Dữ liệu test có thể ghi phải nằm trong môi trường tạm. Dùng mock cho dịch vụ bên ngoài. Không chạy seed hoặc migration vào DB thật để chuẩn bị kiểm thử.
- Đối chiếu HTTP và kết quả nghiệp vụ. Khi duyệt chương, kiểm tra thêm trạng thái được lưu. Với tổ hợp đầu vào, giữ thứ tự xác định để so sánh kết quả qua các lần chạy.
- Khi DOM thay đổi có chủ đích, xem khác biệt trước khi cập nhật mẫu. Giữ các kiểm tra hành vi khi cập nhật mẫu.
- Chạy lint, TypeScript, kiểm thử liên quan và build theo [README](README.md).
- Khi nhóm tạo PR, nêu mục tiêu, file có ảnh hưởng, bằng chứng trước và sau, cách kiểm tra lại. Nhờ người khác review và lưu nhận xét. Mô tả commit theo phạm vi, ví dụ `refactor(author): tách phân trang danh bạ`.
