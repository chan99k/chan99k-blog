import { isOwner } from "../../domain/access/KeyRecord";
import { expressionRef, unapprove, type Expression } from "../../domain/interview/Expression";
import { AppError } from "../../errors";
import type { ExpressionStore, KeyStore } from "../ports";

/**
 * 승인 취소 (C9K-467, 2026-12-04 소유자 결정). 표현 파일을 지우지 않고 status 를 draft 로 내린다.
 * draft 는 빌드 산출물과 CORPUS 업로드에서 빠지고(velite.config.ts, corpus-plan.mjs, check-draft-leak.mjs),
 * 다시 published 로 올리면 되돌릴 수 있다. 이미 draft 면 파일을 다시 쓰지 않고 그대로 돌려준다.
 *
 * KV 의 후보 문서(approved)는 건드리지 않는다. 내보내기 스크립트는 파일이 이미 있는 ref 를 건너뛰므로
 * 취소한 표현이 다시 published 로 생기지 않는다(expressions-plan.mjs).
 */
export async function unapproveExpression(
  deps: { keys: KeyStore; expressions: ExpressionStore },
  input: { keyId: string; sessionId: string; candidateId: string },
): Promise<Expression> {
  const owner = await deps.keys.find(input.keyId);
  if (!owner || !isOwner(owner)) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "소유자만 승인을 취소할 수 있습니다");
  }
  const ref = expressionRef(input.sessionId, input.candidateId);
  const found = await deps.expressions.find(ref);
  if (!found) throw new AppError("EXPRESSION_NOT_FOUND", 404, "승인한 표현 파일을 찾을 수 없습니다");
  const { next, changed } = unapprove(found);
  if (changed) await deps.expressions.setStatus(ref, next.status);
  return next;
}
