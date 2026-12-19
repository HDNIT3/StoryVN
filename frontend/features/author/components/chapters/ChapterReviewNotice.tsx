export function ChapterReviewNotice({ status }: { status?: string }) {
  if (!status || status === "PUBLISHED") return null;
  return <p data-chapter-review-policy role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
    Tác phẩm chưa được duyệt. Bạn chỉ có thể lưu chương nháp; hãy chờ tác phẩm được duyệt trước khi gửi duyệt chương.
  </p>;
}
