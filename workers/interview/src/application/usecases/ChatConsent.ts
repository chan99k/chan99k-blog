import { isOwner } from "../../domain/access/KeyRecord";
import type { InviteLink } from "../../domain/access/InviteLink";
import { isExpired, remainingTurns } from "../../domain/access/UsagePolicy";
import { canAsk, type ConsentItem } from "../../domain/chat/Consent";
import { AppError } from "../../errors";
import type { KeyStore } from "../ports";
import type { InviteLinks } from "./InviteLinks";

type ChatStatusDeps = { keys: KeyStore; inviteLinks: Pick<InviteLinks, "find" | "consent"> };

export interface ChatStatus {
  role: "owner" | "reviewer";
  consent: { transfer: boolean; records: boolean };
  /** 회수된 초대인가. 화면은 동의 판보다 먼저 이것으로 막는다(PR #53 리뷰 M3). owner 는 false */
  revoked: boolean;
  /** 만료된 초대인가. owner 는 false */
  expired: boolean;
  canAsk: boolean;
  /** 남은 질문 수. 초대 확인, 채팅 턴과 같은 쓴 턴 수(InviteState 의 카운트)로 센다. owner 는 null */
  turnsRemaining: number | null;
}

const OWNER_STATUS: ChatStatus = {
  role: "owner",
  consent: { transfer: true, records: true },
  revoked: false,
  expired: false,
  canAsk: true,
  turnsRemaining: null,
};

/**
 * 채팅바가 첫 질문 전에 묻는다: 동의했는가, 몇 번 남았는가. 읽기만 한다.
 * owner 는 동의 대상이 아니다(자기 자료를 자기가 묻는다).
 * 초대 링크 상태에 닿지 못하면 503 이다(채팅은 닫힌 쪽으로 막는다, ADR-049 결정 7)
 */
export async function readChatStatus(deps: ChatStatusDeps, key: string, now: Date): Promise<ChatStatus> {
  const record = await deps.keys.find(key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (isOwner(record)) return OWNER_STATUS;
  const link = await deps.inviteLinks.find(key);
  if (!link) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  return statusOf(link, now);
}

/**
 * 동의를 초대 링크 상태에 남긴다(ADR-049). KV 레코드는 다시 쓰지 않는다.
 * 철회는 이 조각에 없다. 동의하지 않은 채로 두면 자유 질문만 막히고 검색과 프리셋은 그대로다.
 * 회수됐거나 만료된 초대에는 쓰지 않고 403 을 던진다(초대 확인과 같은 코드, 초대 링크 module).
 */
export async function recordChatConsent(
  deps: ChatStatusDeps,
  input: { key: string; items: ConsentItem[]; now: Date },
): Promise<ChatStatus> {
  const record = await deps.keys.find(input.key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  if (isOwner(record)) return OWNER_STATUS;
  return statusOf(await deps.inviteLinks.consent(input.key, input.items, input.now), input.now);
}

function statusOf(link: InviteLink, now: Date): ChatStatus {
  const expired = isExpired(link.record, now);
  return {
    role: "reviewer",
    consent: { transfer: Boolean(link.consent?.transferAt), records: Boolean(link.consent?.recordsAt) },
    revoked: link.revoked,
    expired,
    canAsk: canAsk(link.consent) && !link.revoked && !expired,
    turnsRemaining: remainingTurns(link),
  };
}
