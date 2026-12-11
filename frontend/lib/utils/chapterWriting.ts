export const MAX_CHAPTER_WORDS = 3000;
export function countChapterWords(content: string = ""): number {
  const entities: Record<string, string> = {nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'"};
  const text = content.normalize("NFC")
    .replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(?:p|div|h[1-6]|blockquote|li|pre|section|article|br|hr)\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, value: string) => {
      const n = value[0].toLowerCase() === "x" ? parseInt(value.slice(1), 16) : Number(value);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/&(nbsp|amp|lt|gt|quot|apos);/gi, (_, key: string) => entities[key.toLowerCase()])
    .replace(/[\u200b-\u200d\ufeff\u00ad]/gu, "").trim();
  return text ? text.split(/\s+/u).length : 0;
}
export function chapterContentError(content: string): string | null {
  const count = countChapterWords(content);
  if (!count) return "Vui lòng nhập nội dung chương";
  return count > MAX_CHAPTER_WORDS ? "Nội dung chương không được vượt quá 3.000 chữ" : null;
}
