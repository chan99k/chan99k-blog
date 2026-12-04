/**
 * 승인한 표현 파일(`content/expressions/*.md`) 하나 (C9K-467). 파일 모양의 SSOT 는 velite.config.ts 의
 * expressions 컬렉션이고, 파일을 만드는 쪽은 scripts/expressions-plan.mjs 다. 여기는 승인 화면이 다루는 만큼만 둔다.
 *
 * 공개 경계는 status 하나다. published 만 빌드 산출물과 CORPUS 업로드에 실린다. 승인 취소는 파일을 지우지 않고
 * draft 로 내린다(2026-12-04 소유자 결정). 다시 published 로 올리면 되돌릴 수 있다.
 */

export const EXPRESSION_STATUSES = ["published", "draft"] as const;
export type ExpressionStatus = (typeof EXPRESSION_STATUSES)[number];

export interface Expression {
  /** "{세션 id}:{후보 id}". 파일의 frontmatter ref 와 같다 */
  ref: string;
  /** 승인한 날(Asia/Seoul, YYYY-MM-DD) */
  approvedAt: string;
  status: ExpressionStatus;
  /** 승인한 문단(본문). 앞뒤 공백을 뺀 것 */
  text: string;
}

/** 파일과 frontmatter 의 ref. scripts/expressions-plan.mjs 의 refOf 와 같은 모양이다 */
export function expressionRef(sessionId: string, candidateId: string): string {
  return `${sessionId}:${candidateId}`;
}

/** frontmatter 의 status 값을 읽는다. velite 처럼 없으면 draft 이고, 모르는 값은 null 이다 */
export function expressionStatusOf(raw: unknown): ExpressionStatus | null {
  if (raw === undefined) return "draft";
  return (EXPRESSION_STATUSES as readonly unknown[]).includes(raw) ? (raw as ExpressionStatus) : null;
}

/**
 * 승인 취소의 판정. 이미 draft 면 바꿀 것이 없다(같은 요청을 두 번 보내도 결과가 같다).
 * 던지지 않고 다음 상태와 바뀌었는지만 돌려준다
 */
export function unapprove(expression: Expression): { next: Expression; changed: boolean } {
  if (expression.status === "draft") return { next: expression, changed: false };
  return { next: { ...expression, status: "draft" }, changed: true };
}
