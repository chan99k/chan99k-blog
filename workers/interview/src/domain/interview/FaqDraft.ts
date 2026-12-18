import type { Expression } from "./Expression";

/**
 * 승인한 표현을 FAQ 로 올리기 (C9K-436 항목 3, 2026-12-04 소유자 결정: 올릴 때 새 FAQ 파일을 만든다).
 * 표현 파일은 그대로 두고 `content/faq/<slug>.md` 를 새로 만든다. 파일 모양의 SSOT 는 velite.config.ts 의
 * faq 컬렉션이다. 여기는 그 가운데 새 파일이 쓰는 만큼만 맞춘다.
 *
 * 새 FAQ 는 늘 `status: draft` 로 시작하고, 소유자가 읽고 published 로 바꿔 커밋해야 공개된다. 표현 문단에는 출처 링크가
 * 없다. 링크 없이 발행하면 "직접 쓴 답변" 표시만 붙고(C9K-409 결정 6), 발행된 글이나 프로젝트의 문단 링크를 붙이면 번호 칩과
 * 출처가 된다(src/lib/faqBuild.ts).
 * 질문 문구는 소유자가 고쳐 쓴 것만 받는다. 표현 파일에는 원래 질문이 없다(C9K-406 결정 7).
 *
 * domain 이라 던지지 않고 판정 결과를 돌려준다.
 */

/** velite.config.ts 의 faq.question 상한과 같다. zod 처럼 UTF-16 길이로 센다 */
export const MAX_FAQ_QUESTION_CHARS = 200;
/** 파일 이름이 곧 slug 다(computedSlug). 소문자, 숫자, 하이픈만 받아 경로를 벗어날 수 없게 한다 */
export const FAQ_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_FAQ_SLUG_CHARS = 80;

/** 제어 문자와 줄 구분 문자. 질문은 한 줄이라 줄바꿈과 탭도 받지 않는다 */
const CONTROL_CHARS = /[\u0000-\u001F\u007F\u2028\u2029]/;
/** 짝 없는 서로게이트. JSON.stringify 가 \udXXX 로 쓰는데 YAML 이 받지 않아 빌드가 멈춘다 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export type FaqDraftInput = { slug: string; question: string };

export type FaqDraftResult =
  | { ok: true; slug: string; body: string }
  | { ok: false; reason: "slug" | "question" | "empty-expression" };

/**
 * 새 FAQ 파일의 본문을 만든다. today 는 Asia/Seoul 날짜(YYYY-MM-DD)이고 updatedAt 에 들어간다.
 * 질문은 JSON 문자열로 쓴다. JSON 문자열은 YAML 의 큰따옴표 문자열이기도 해서 따옴표와 역슬래시가 안전하다
 */
export function faqDraftFromExpression(expression: Expression, input: FaqDraftInput, today: string): FaqDraftResult {
  const slug = input.slug.trim();
  if (slug.length === 0 || slug.length > MAX_FAQ_SLUG_CHARS || !FAQ_SLUG.test(slug)) return { ok: false, reason: "slug" };
  const question = input.question.trim();
  if (question.length === 0 || question.length > MAX_FAQ_QUESTION_CHARS || CONTROL_CHARS.test(question) || LONE_SURROGATE.test(question)) {
    return { ok: false, reason: "question" };
  }
  const answer = expression.text.trim();
  if (answer.length === 0) return { ok: false, reason: "empty-expression" };
  const body = [
    "---",
    `question: ${JSON.stringify(question)}`,
    "scope: all",
    "chip: false",
    "status: draft",
    `updatedAt: ${today}`,
    "---",
    "",
    answer,
    "",
  ].join("\n");
  return { ok: true, slug, body };
}
