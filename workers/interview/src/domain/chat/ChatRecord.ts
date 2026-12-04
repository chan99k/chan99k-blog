/**
 * 채팅 한 턴의 기록(ADR-045 결정 4). 질문과 답의 본문은 담지 않는다.
 * 남기는 것: 초대 링크(keyId), 일 단위 날짜, 토큰과 비용, 인용된 글과 문단 id, 답했는지.
 * 턴 수는 이 기록의 개수다(초대의 턴 한도는 COUNTERS 의 집계가 따로 센다).
 */
import type { TokenUsage } from "../budget/BudgetPolicy";
import type { CiteTarget, SourceKind } from "./Citation";

export const CHAT_RECORD_VERSION = 1;

export interface ChatTurnRecord {
  v: typeof CHAT_RECORD_VERSION;
  keyId: string;
  /** 서울 기준 일 단위 날짜 */
  date: string;
  usage: TokenUsage;
  costKrw: number;
  answered: boolean;
  cites: { kind: SourceKind; slug: string; pid: string }[];
}

export function toTurnRecord(input: {
  keyId: string;
  date: string;
  usage: TokenUsage;
  costKrw: number;
  answered: boolean;
  cited: readonly CiteTarget[];
}): ChatTurnRecord {
  return {
    v: CHAT_RECORD_VERSION,
    keyId: input.keyId,
    date: input.date,
    usage: input.usage,
    costKrw: input.costKrw,
    answered: input.answered,
    cites: input.cited.map((c) => ({ kind: c.kind, slug: c.slug, pid: c.pid })),
  };
}
