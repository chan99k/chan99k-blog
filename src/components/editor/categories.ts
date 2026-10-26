/**
 * velite.config.ts posts 컬렉션의 CATEGORIES와 수동 동기화한다(SSOT는 그쪽).
 * workers/interview의 SavePostDraft.ts도 같은 목록을 복사해 들고 있다 - 어드민은
 * 블로그(src)와 워커(workers) 양쪽 경계에 걸쳐 있어 복사가 유일한 선택이다
 * (SidebarContent.tsx와 같은 패턴: 클라이언트 컴포넌트에서 `@/lib/content`를
 * import하면 draft 포함 원본 .velite 배열이 번들에 박힌다).
 */
export const CATEGORIES = [
  "spring",
  "kotlin",
  "java",
  "architecture",
  "payment",
  "security",
  "infra",
  "frontend",
  "cs",
  "algorithm",
  "retro",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  spring: "스프링",
  kotlin: "코틀린",
  java: "자바",
  architecture: "아키텍처",
  payment: "결제",
  security: "보안",
  infra: "인프라",
  frontend: "프론트엔드",
  cs: "CS 기초",
  algorithm: "알고리즘",
  retro: "회고",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as Category] ?? category;
}
