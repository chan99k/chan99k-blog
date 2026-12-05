import type { ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import { remainingTurns } from "../../domain/access/UsagePolicy";
import { AppError } from "../../errors";
import type { InviteTokenReader } from "../ports";
import type { InviteLinks } from "./InviteLinks";

export interface VerifyInviteResult {
  record: ReviewerKeyRecord;
  /** 이번 검증이 이 회사의 첫 방문이었는가. 추적 로그의 신호다. 방문을 적지 못했으면 false 다 */
  firstVisit: boolean;
  /** 이번 검증 시점의 잔여 턴. 채팅 턴, 채팅 상태와 같은 쓴 턴 수(InviteState 의 카운트)로 센다. 0 아래로 내려가지 않는다 */
  turnsRemaining: number;
}

/**
 * 초대 토큰을 검증하고 방문을 기록한다.
 *
 * 토큰은 "누구인지"만 싣고, 회수와 쓴 턴 수는 초대 링크 상태가, 만료와 한도는 KV 레코드가 소유한다. 서명된 토큰만으로는
 * 회수가 불가능하기 때문이다 — 서명 시크릿을 돌리면 전 tier가 한꺼번에 죽는다.
 * 방문 기록과 판정은 초대 링크 module 이 한다. 상태에 닿지 못하면 방문 시각만 빠지고 확인은 성공한다(ADR-049 결정 7).
 * 그때 남은 턴은 레코드의 한도 그대로다(쓴 턴 수를 모른다). 채팅은 상태를 다시 읽어 막는다
 */
export async function verifyInvite(
  deps: { invites: InviteTokenReader; inviteLinks: Pick<InviteLinks, "visit"> },
  token: string,
  now: Date,
): Promise<VerifyInviteResult> {
  const key = await deps.invites.read(token);
  if (!key) throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");
  const { link, firstVisit } = await deps.inviteLinks.visit(key, now);
  return { record: link.record, firstVisit, turnsRemaining: remainingTurns(link) };
}
