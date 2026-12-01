import sanitizeHtml from 'sanitize-html';

// Chuyển giới thiệu có HTML thành văn bản cho embedding và phần mô tả gợi ý.
export function plainText(value: string): string {
  return sanitizeHtml(
    // Giữ khoảng cách giữa các đoạn để từ ở hai thẻ liền nhau không bị dính.
    value.replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6]|blockquote)>/gi, ' '),
    {
      allowedTags: [],
      allowedAttributes: {},
    },
  )
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
      const point =
        code.startsWith('x') || code.startsWith('X')
          ? Number.parseInt(code.slice(1), 16)
          : Number.parseInt(code, 10);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

// Bỏ dấu tiếng Việt, thống nhất chữ thường và khoảng trắng để so sánh tên truyện.
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Hợp hạng keyword và vector theo RRF. Mỗi ID xuất hiện một lần trong kết quả.
export function mergeSearchRanks(
  keyword: string[],
  semantic: string[],
  exact: string[] = [],
): string[] {
  const scores = new Map<string, number>();
  // Mỗi nguồn cộng 1 / (60 + thứ hạng), với thứ hạng bắt đầu từ 1.
  for (const list of [keyword, semantic])
    list.forEach((id, i) =>
      scores.set(id, (scores.get(id) || 0) + 1 / (61 + i)),
    );
  // Đưa tên khớp chính xác lên trước và dùng ID để giữ thứ tự ổn định khi hòa điểm.
  const pinned = new Set(exact);
  return [...scores.keys()].sort(
    (a, b) =>
      Number(pinned.has(b)) - Number(pinned.has(a)) ||
      scores.get(b)! - scores.get(a)! ||
      a.localeCompare(b),
  );
}
