import type { KeyRecord } from "../../domain/access/KeyRecord";
import { AppError } from "../../errors";
import type { KeyStore } from "../ports";

/** 체험 키를 검증하고 레코드를 돌려준다. 토큰 발급·쿠키는 HTTP 계층의 일이다. */
export async function verifyTrialKey(
  deps: { keys: KeyStore },
  key: string | undefined,
): Promise<KeyRecord> {
  if (!key) throw new AppError("VALIDATION_ERROR", 400, "key가 필요합니다");

  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "유효하지 않은 키입니다");

  return record;
}
