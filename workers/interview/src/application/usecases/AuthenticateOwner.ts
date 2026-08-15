import type { OwnerKeyRecord } from "../../domain/access/KeyRecord";
import { AppError } from "../../errors";
import type { AccessVerifier, KeyStore } from "../ports";

/**
 * Cloudflare Access를 통과한 신원을 owner 레코드로 바꾼다.
 *
 * 신뢰의 뿌리는 Access가 발급한 JWT의 서명이다. `Cf-Access-Authenticated-User-Email`
 * 헤더만 보고 통과시키면, Access가 이 경로에 실제로 걸려 있지 않을 때 누구나 그 헤더를
 * 위조해 owner가 된다 — owner는 무제한이므로 그 실수의 비용이 곧 예산 상한이다.
 * 그래서 헤더가 아니라 JWT를 검증한다.
 */
export async function authenticateOwner(
  deps: { keys: KeyStore; access: AccessVerifier },
  jwt: string | undefined,
  ownerEmail: string,
): Promise<OwnerKeyRecord> {
  if (!jwt) throw new AppError("ACCESS_REQUIRED", 401, "Access 인증이 필요합니다");

  const identity = await deps.access.verify(jwt);
  if (!identity) throw new AppError("ACCESS_REQUIRED", 401, "Access 인증에 실패했습니다");

  // Access 정책이 넓게 잡혀 다른 사람이 통과하더라도 여기서 한 번 더 좁힌다.
  if (identity.email.toLowerCase() !== ownerEmail.toLowerCase()) {
    throw new AppError("ACCESS_FORBIDDEN", 403, "owner 계정이 아닙니다");
  }

  const record = await deps.keys.find(`owner:${identity.email.toLowerCase()}`);
  if (record?.role === "owner") return record;

  // owner 레코드는 최초 진입 시 자동 생성한다 — 수동 시딩 단계를 없앤다.
  const created: OwnerKeyRecord = {
    role: "owner",
    key: `owner:${identity.email.toLowerCase()}`,
    tier: "sonnet",
  };
  await deps.keys.save(created);
  return created;
}
