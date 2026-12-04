import { isOwner } from "../../domain/access/KeyRecord";
import { canAsk, withConsent, type ConsentItem } from "../../domain/chat/Consent";
import { AppError } from "../../errors";
import type { KeyStore, UsageCounter } from "../ports";

export interface ChatStatus {
  role: "owner" | "reviewer";
  consent: { transfer: boolean; records: boolean };
  canAsk: boolean;
  /** 남은 질문 수. owner 는 null */
  turnsRemaining: number | null;
}

/**
 * 채팅바가 첫 질문 전에 묻는다: 동의했는가, 몇 번 남았는가. 읽기만 한다.
 * owner 는 동의 대상이 아니다(자기 자료를 자기가 묻는다).
 */
export async function readChatStatus(
  deps: { keys: KeyStore; usage: UsageCounter },
  key: string,
): Promise<ChatStatus> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (isOwner(record)) {
    return { role: "owner", consent: { transfer: true, records: true }, canAsk: true, turnsRemaining: null };
  }
  const used = (await deps.usage.read(key)).total;
  return {
    role: "reviewer",
    consent: { transfer: Boolean(record.consent?.transferAt), records: Boolean(record.consent?.recordsAt) },
    canAsk: canAsk(record.consent) && !record.revoked,
    turnsRemaining: Math.max(0, record.totalLimit - used),
  };
}

/**
 * 동의를 초대 레코드에 남긴다. 레코드를 읽고 그 위에 얹어 쓴다(ops.md: 발급 시점 JSON 으로 덮으면 방문 기록이 날아간다).
 * 철회는 이 조각에 없다. 동의하지 않은 채로 두면 자유 질문만 막히고 검색과 프리셋은 그대로다.
 */
export async function recordChatConsent(
  deps: { keys: KeyStore; usage: UsageCounter },
  input: { key: string; items: ConsentItem[]; now: Date },
): Promise<ChatStatus> {
  const record = await deps.keys.find(input.key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (!isOwner(record) && input.items.length > 0) {
    await deps.keys.save({ ...record, consent: withConsent(record.consent, input.items, input.now) });
  }
  return readChatStatus(deps, input.key);
}
