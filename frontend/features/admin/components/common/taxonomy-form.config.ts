export const taxonomyFormConfig = {
  category: {
    width: "max-w-lg",
    bodyClass: "p-6 space-y-4 max-h-[75vh] overflow-y-auto",
    editTitle: "Chỉnh sửa thể loại", newTitle: "Thêm thể loại mới", submitLabel: "Tạo thể loại",
    emptyName: "Vui lòng nhập tên thể loại", invalidName: "Tên thể loại phải từ 2 đến 50 ký tự",
    nameLabel: "Tên thể loại / danh mục", namePlaceholder: "Ví dụ: Tiên Hiệp, Đô Thị, Huyền Huyễn...",
    nameHint: "Từ 2 đến 50 ký tự, tên thể loại không được trùng lặp.", slugPlaceholder: "tien-hiep",
    slugHint: "Chuỗi định danh hiển thị trên URL. Nếu để trống sẽ tự động lấy từ tên.",
    activeClass: "pt-1", activeLabel: "Kích hoạt thể loại (hiển thị trên thanh menu và bộ lọc truyện)",
    iconPath: "M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z",
  },
  tag: {
    width: "max-w-md", bodyClass: "p-6 space-y-4",
    editTitle: "Chỉnh sửa thẻ tag", newTitle: "Thêm thẻ tag mới", submitLabel: "Tạo thẻ tag",
    emptyName: "Vui lòng nhập tên thẻ tag", invalidName: "Tên thẻ tag phải từ 2 đến 50 ký tự",
    nameLabel: "Tên thẻ tag", namePlaceholder: "Ví dụ: Xuyên Không, Hệ Thống, Trọng Sinh...",
    nameHint: "Từ 2 đến 50 ký tự, không được trùng với tag đã tồn tại.", slugPlaceholder: "xuyen-khong",
    slugHint: "Định danh trên đường dẫn URL. Nếu bỏ trống, hệ thống sẽ tự sinh từ tên tag.",
    activeClass: "pt-2", activeLabel: "Kích hoạt thẻ tag (cho phép người đọc & tác giả gắn thẻ)",
    iconPath: "M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z",
  },
};
