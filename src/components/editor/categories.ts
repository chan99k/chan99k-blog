/**
 * velite.config.ts posts 컬렉션의 CATEGORIES와 수동 동기화한다(SSOT는 그쪽).
 * workers/interview의 SavePostDraft.ts도 같은 목록을 복사해 들고 있다 - 어드민은
 * 블로그(src)와 워커(workers) 양쪽 경계에 걸쳐 있어 복사가 유일한 선택이다
 * (셸의 MenuPanel.tsx도 이 사본을 쓴다: 클라이언트 컴포넌트에서 `@/lib/content`를
 * import하면 draft 포함 원본 .velite 배열이 번들에 박힌다).
 */
export const CATEGORIES = [
  "infra",
  "backend",
  "frontend",
  "cs",
  "security",
  "retro",
] as const;

export type Category = (typeof CATEGORIES)[number];

/** 화면에 보이는 분류 이름. 카드, 거르기 칩, 메뉴 패널, 분류별 목록의 제목이 모두 여기서 가져온다 */
export const CATEGORY_LABELS: Record<Category, string> = {
  infra: "인프라",
  backend: "백엔드",
  frontend: "프론트엔드",
  cs: "CS 기초",
  security: "보안",
  retro: "회고",
};

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as Category] ?? category;
}
