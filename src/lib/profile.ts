/**
 * 첫 화면(포트폴리오)에 실리는 소유자의 글. 화면 코드와 떼어 여기에만 둔다.
 *
 * 이 파일의 문장은 소유자가 쓴다. 비어 있는 항목은 화면이 그 구획을 그리지 않는다.
 * 자리를 채우려고 임시 문구를 넣지 않는다(content.md 의 placeholder 규칙, 2026-07 사고).
 */

/** 표어 한 조각의 글자 처리. 강조할 낱말과 조사를 가른다 */
export type MottoTone = "muted" | "strong" | "accent" | "particle";

export type MottoPiece = { text: string; tone: MottoTone };

/**
 * 표어(C9K-419 결정 2). 두 줄로 엇갈려 놓는다. 윗줄이 왼쪽, 아랫줄이 오른쪽이다.
 * 낱말별 글자 처리는 시안의 해석이고 확정이 아니다. 바꾸려면 tone 만 고친다.
 */
export const MOTTO: MottoPiece[][] = [
  [
    { text: "망상", tone: "muted" },
    { text: "에서", tone: "particle" },
    { text: "상상", tone: "accent" },
    { text: "으로,", tone: "particle" },
  ],
  [
    { text: "상상", tone: "accent" },
    { text: "에서", tone: "particle" },
    { text: "현상", tone: "strong" },
    { text: "으로", tone: "particle" },
  ],
];

/**
 * 자기소개. 문단마다 한 항목이다. 소유자가 직접 쓰고, 회사별로 다르게 쓰지 않는다
 * (C9K-419 결정 2). 아직 쓰지 않아 비어 있고, 비어 있는 동안 첫 화면에 자기소개 구획은 없다.
 */
export const INTRO: string[] = [];

/** 역할과 주로 쓰는 기술. `/about-me` 의 소개 카드에 있던 값이다 */
export const ROLE = "백엔드 개발자";
export const STACK: string[] = ["Spring", "Kotlin", "Java"];

/** 연락처. `/about-me` 에 있던 링크를 그대로 옮겼다 */
export const CONTACTS: Array<{ label: string; href: string }> = [
  { label: "GitHub", href: "https://github.com/chan99k" },
  { label: "Email", href: "mailto:kjkj5868@gmail.com" },
];

/** 글 구획의 문구(C9K-398 정정). 발행된 글이 없으면 구획째 그리지 않는다 */
export const POSTS_SECTION = {
  title: "And One More Thing...",
  lead: "경험을 글로 남겨가고 있습니다.",
};
