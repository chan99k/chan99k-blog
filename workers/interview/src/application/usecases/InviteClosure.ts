import { AppError } from "../../errors";
import type { InviteClosure, InviteClosureKind, InviteDirectory, KeyStore } from "../ports";

/**
 * 초대 레코드를 쓴 쪽이 쓴 뒤에 부른다(C9K-471, KV 되살아남 M2). 운영자가 닫았다는 표시가 있으면 그 결정을 다시 얹는다:
 * revoked 면 레코드를 읽어 revoked:true 를 얹고, removed 면 레코드를 지운다. 따른 표시를 돌려준다(없으면 null).
 *
 * 왜 쓴 뒤인가: 운영자는 표시를 남긴 뒤에 회수나 삭제를 쓴다(EraseInviteRecords). 이쪽이 쓴 뒤에 표시를 읽었는데 없었다면
 * 그 읽기는 표시보다 앞이고, 이쪽의 쓰기는 더 앞이다. 그러면 운영자의 회수나 삭제가 이쪽 쓰기보다 뒤에 일어나 이긴다.
 * 표시가 있었다면 여기서 다시 얹는다. 어느 순서든 운영자의 결정이 남는다.
 *
 * 남는 위험: 손으로 한 회수(wrangler kv, ops.md)는 표시를 남기지 않아 이 보호 밖이다. 표시를 읽지 못하면(DO 실패,
 * 바인딩 없음) 예전처럼 아무것도 하지 않는다. KV 의 마지막 쓰기 우선이 실제 시각 순서와 어긋나는 짧은 창은 남는다.
 */
export async function honorInviteClosure(
  deps: { keys: KeyStore; closure?: InviteClosureDeps },
  keyId: string,
): Promise<InviteClosureKind | null> {
  if (!deps.closure) return null;
  const kind = await deps.closure.marks.read(keyId).catch(() => null);
  if (kind === "removed") {
    await deps.closure.directory.remove(keyId).catch(() => undefined);
    return kind;
  }
  if (kind === "revoked") {
    const current = await deps.keys.find(keyId);
    if (current && current.role === "reviewer" && current.revoked !== true) {
      await deps.keys.save({ ...current, revoked: true });
    }
  }
  return kind;
}

/** 표시를 따른 뒤 요청을 막는다. 레코드를 처음 읽은 때는 열려 있었지만 그사이 운영자가 닫았다 */
export function closedByOperator(kind: InviteClosureKind | null): void {
  if (kind === "revoked") throw new AppError("INVITE_REVOKED", 403, "회수된 초대 링크입니다");
  if (kind === "removed") throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");
}

export interface InviteClosureDeps {
  marks: InviteClosure;
  /** removed 표시를 따라 레코드를 지운다 */
  directory: Pick<InviteDirectory, "remove">;
}
