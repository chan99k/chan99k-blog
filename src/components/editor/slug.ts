/** 서버(SavePostDraft.ts)와 같은 규칙: 소문자, 숫자, 하이픈만 */
export const SLUG_PATTERN = /^[a-z0-9-]+$/;

export function isValidSlug(value: string): boolean {
  return value.length > 0 && SLUG_PATTERN.test(value);
}

/** 제목에서 slug 초안을 만든다. 한글 등 패턴 밖 문자는 하이픈으로 뭉친다 */
export function slugify(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
