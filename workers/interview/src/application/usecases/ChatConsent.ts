import { isOwner } from "../../domain/access/KeyRecord";
import { isExpired } from "../../domain/access/UsagePolicy";
import { canAsk, withConsent, type ConsentItem } from "../../domain/chat/Consent";
import { AppError } from "../../errors";
import type { ChatGateTally, KeyStore, UsageCounter } from "../ports";
import { closedByOperator, honorInviteClosure, type InviteClosureDeps } from "./InviteClosure";
import { assertInviteOpen, remainingInviteTurns } from "./InviteTurn";

type ChatStatusDeps = { keys: KeyStore; usage: UsageCounter; gateTally?: ChatGateTally; inviteClosure?: InviteClosureDeps };

export interface ChatStatus {
  role: "owner" | "reviewer";
  consent: { transfer: boolean; records: boolean };
  /** 회수된 초대인가. 화면은 동의 판보다 먼저 이것으로 막는다(PR #53 리뷰 M3). owner 는 false */
  revoked: boolean;
  /** 만료된 초대인가. owner 는 false */
  expired: boolean;
  canAsk: boolean;
  /** 남은 질문 수. 초대 확인, 채팅 턴과 같은 규칙으로 센다(InviteTurn). owner 는 null */
  turnsRemaining: number | null;
}

/**
 * 채팅바가 첫 질문 전에 묻는다: 동의했는가, 몇 번 남았는가. 읽기만 한다.
 * owner 는 동의 대상이 아니다(자기 자료를 자기가 묻는다).
 */
export async function readChatStatus(
  deps: ChatStatusDeps,
  key: string,
  now: Date,
): Promise<ChatStatus> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (isOwner(record)) {
    return {
      role: "owner",
      consent: { transfer: true, records: true },
      revoked: false,
      expired: false,
      canAsk: true,
      turnsRemaining: null,
    };
  }
  const turnsRemaining = await remainingInviteTurns(deps, record);
  const revoked = Boolean(record.revoked);
  const expired = isExpired(record, now);
  return {
    role: "reviewer",
    consent: { transfer: Boolean(record.consent?.transferAt), records: Boolean(record.consent?.recordsAt) },
    revoked,
    expired,
    canAsk: canAsk(record.consent) && !revoked && !expired,
    turnsRemaining,
  };
}

/**
 * 동의를 초대 레코드에 남긴다. 레코드를 읽고 그 위에 얹어 쓴다(ops.md: 발급 시점 JSON 으로 덮으면 방문 기록이 날아간다).
 * 철회는 이 조각에 없다. 동의하지 않은 채로 두면 자유 질문만 막히고 검색과 프리셋은 그대로다.
 *
 * 회수됐거나 만료된 초대에는 쓰지 않고 403 을 던진다(초대 확인과 같은 코드, VerifyInvite). 회수 레코드를 읽어 덮어쓰면
 * 회수와 거의 같은 순간의 쓰기가 revoked 를 지우는 길이 하나 더 생긴다(ops.md, PR #53 리뷰 M3).
 */
export async function recordChatConsent(
  deps: ChatStatusDeps,
  input: { key: string; items: ConsentItem[]; now: Date },
): Promise<ChatStatus> {
  const record = await deps.keys.find(input.key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (!isOwner(record)) {
    assertInviteOpen(record, input.now);
    if (input.items.length > 0) {
      await deps.keys.save({ ...record, consent: withConsent(record.consent, input.items, input.now) });
      // 회수나 삭제와 겹친 동의 기록이 레코드를 되살리지 않게, 쓴 뒤에 운영자의 표시를 따른다(C9K-471, M2)
      closedByOperator(await honorInviteClosure({ keys: deps.keys, closure: deps.inviteClosure }, input.key));
    }
  }
  return readChatStatus(deps, input.key, input.now);
}
