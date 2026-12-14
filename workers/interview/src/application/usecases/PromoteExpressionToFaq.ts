import { isOwner } from "../../domain/access/KeyRecord";
import { drillDate } from "../../domain/drill/Drill";
import { expressionRef } from "../../domain/interview/Expression";
import { faqDraftFromExpression } from "../../domain/interview/FaqDraft";
import { AppError } from "../../errors";
import type { ExpressionStore, FaqDraftStore, KeyStore } from "../ports";

const INVALID: Record<"slug" | "question" | "empty-expression", string> = {
  slug: "slug 는 소문자, 숫자, 하이픈으로 80자까지입니다",
  question: "질문은 한 줄로 200자까지입니다",
  "empty-expression": "표현 문단이 비어 있어 FAQ 로 올릴 수 없습니다",
};

/**
 * 승인한 표현을 FAQ 로 올리기 (C9K-436 항목 3, 2026-12-04 소유자 결정). 표현 파일은 건드리지 않고
 * `content/faq/<slug>.md` 를 draft 로 새로 만든다. 같은 slug 의 FAQ 가 있으면 덮어쓰지 않고 409 다.
 *
 * 화면은 published 표현에만 단추를 보이지만 여기서는 표현의 status 를 보지 않는다. 새 FAQ 가 draft 로 시작하고
 * published 로 바꾸는 것은 소유자가 git 에서 하는 일이라, 공개 경계는 FAQ 파일의 status 하나로 지켜진다.
 */
export async function promoteExpressionToFaq(
  deps: { keys: KeyStore; expressions: ExpressionStore; faqDrafts: FaqDraftStore },
  input: { keyId: string; sessionId: string; candidateId: string; slug: string; question: string; now: Date },
): Promise<{ slug: string }> {
  const owner = await deps.keys.find(input.keyId);
  if (!owner || !isOwner(owner)) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "소유자만 표현을 FAQ 로 올릴 수 있습니다");
  }
  const found = await deps.expressions.find(expressionRef(input.sessionId, input.candidateId));
  if (!found) throw new AppError("EXPRESSION_NOT_FOUND", 404, "승인한 표현 파일을 찾을 수 없습니다");
  const draft = faqDraftFromExpression(found, { slug: input.slug, question: input.question }, drillDate(input.now));
  if (!draft.ok) throw new AppError("VALIDATION_ERROR", 400, INVALID[draft.reason]);
  const created = await deps.faqDrafts.create(draft.slug, draft.body);
  if (!created) throw new AppError("FAQ_EXISTS", 409, "같은 slug 의 FAQ 파일이 이미 있습니다");
  return { slug: draft.slug };
}
