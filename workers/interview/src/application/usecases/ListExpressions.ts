import { isOwner } from "../../domain/access/KeyRecord";
import type { Expression } from "../../domain/interview/Expression";
import { AppError } from "../../errors";
import type { ExpressionStore, KeyStore } from "../ports";

/**
 * 승인 화면의 "승인한 표현" 목록 (C9K-467). 표현 파일 전부를 승인한 날의 최근 순으로 돌려준다.
 * 라우트가 ownerOnly 를 걸지만, ListReview 와 같이 유스케이스도 소유자인지 다시 본다.
 */
export async function listExpressions(
  deps: { keys: KeyStore; expressions: ExpressionStore },
  input: { keyId: string },
): Promise<Expression[]> {
  const owner = await deps.keys.find(input.keyId);
  if (!owner || !isOwner(owner)) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "소유자만 승인한 표현을 볼 수 있습니다");
  }
  const all = await deps.expressions.list();
  return [...all].sort((a, b) => b.approvedAt.localeCompare(a.approvedAt) || a.ref.localeCompare(b.ref));
}
