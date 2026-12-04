/**
 * 운영 화면(조각 8, C9K-434)이 보여 주는 숫자를 만드는 순수 함수. 저장소를 모른다.
 *
 * 화면에 나가는 것은 숫자와 글 id, 초대 레코드의 운영 필드(회사, 발급과 만료, 방문 시각)뿐이다.
 * 초대받은 사람의 질문 본문은 서버에 없다(답하지 못한 질문만 예외, Unanswered.ts). 그 문장도 500자까지만 내보낸다.
 */
import type { ReviewerKeyRecord } from "../access/KeyRecord";
import { decideUsage } from "../access/UsagePolicy";
import type { ChatTurnRecord } from "./ChatRecord";
import type { SourceKind } from "./Citation";
import { MAX_UNANSWERED_CHARS, type UnansweredQuestion } from "./Unanswered";

/** 초대 링크 id 의 모양. 발급 스크립트(scripts/mint-invite.mjs)가 `invite:<uuid>` 로 만든다 */
const INVITE_KEY = /^invite:[A-Za-z0-9-]{1,64}$/;

/** 운영 경로가 다룰 수 있는 초대 링크 id 인가. owner 키나 다른 접두사는 받지 않는다 */
export function isInviteKeyId(value: string): boolean {
  return INVITE_KEY.test(value);
}

export type InviteStatus = "active" | "revoked" | "expired" | "exhausted";

/** 판정 순서는 UsagePolicy.decideUsage 와 같다(회수, 만료, 소진). 그쪽이 SSOT 다 */
export function inviteStatus(record: ReviewerKeyRecord, used: number, now: Date): InviteStatus {
  const decision = decideUsage(record, { total: used }, now);
  if (decision.allowed) return "active";
  return decision.reason;
}

/** 남은 질문 수. 0 아래로 내려가지 않는다 */
export function remainingTurns(record: ReviewerKeyRecord, used: number): number {
  return Math.max(0, record.totalLimit - used);
}

export interface CitedDoc {
  kind: SourceKind;
  slug: string;
  /** 이 글을 한 번이라도 인용한 턴의 수. 한 턴이 같은 글의 문단 여럿을 인용해도 하나로 센다 */
  turns: number;
}

/** 많이 인용된 글. 인용한 턴 수가 많은 순, 같으면 slug 순이다 */
export function topCited(records: readonly ChatTurnRecord[], limit = 10): CitedDoc[] {
  const counts = new Map<string, CitedDoc>();
  for (const record of records) {
    const seen = new Set<string>();
    for (const cite of record.cites ?? []) {
      const id = `${cite.kind}:${cite.slug}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const entry = counts.get(id) ?? { kind: cite.kind, slug: cite.slug, turns: 0 };
      entry.turns += 1;
      counts.set(id, entry);
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.turns - a.turns || a.slug.localeCompare(b.slug) || a.kind.localeCompare(b.kind))
    .slice(0, limit);
}

/** 화면에 내보낼 답하지 못한 질문. 최근 주가 먼저다. 문장은 500자까지만 자른다(저장 때도 자르지만 한 번 더 지킨다) */
export function unansweredForDisplay(questions: readonly UnansweredQuestion[]): UnansweredQuestion[] {
  return questions
    .filter((q) => typeof q.text === "string" && typeof q.week === "string")
    .map((q) => ({ week: q.week, text: [...q.text].slice(0, MAX_UNANSWERED_CHARS).join("") }))
    .sort((a, b) => b.week.localeCompare(a.week));
}
