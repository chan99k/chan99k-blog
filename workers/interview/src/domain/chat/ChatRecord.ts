/**
 * 채팅 한 턴의 기록(ADR-045 결정 4). 질문과 답의 본문은 담지 않는다.
 * 남기는 것: 초대 링크(keyId), 일 단위 날짜, 토큰과 비용, 인용된 글과 문단 id, 답했는지.
 * 남기지 않는 것: 방문자가 선택 첨부로 고른 문단의 id(2026-12-04 소유자 결정, C9K-472). 고른 문단을 모델이 인용해도
 * 그 인용은 cites 에서 뺀다. 같은 문단을 모델이 도구로 따로 찾아 인용한 경우도 구별하지 않고 뺀다(어느 쪽인지 기록에서
 * 가릴 수 없고, 남기면 "이 링크가 이 문단을 골랐다"가 되살아날 수 있다).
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
  /** 선택 첨부로 고른 문단. 이 문단들의 인용은 cites 에 남기지 않는다 */
  selected?: readonly { kind: SourceKind; slug: string; pid: string }[];
}): ChatTurnRecord {
  const withheld = new Set((input.selected ?? []).map((s) => citeKey(s)));
  return {
    v: CHAT_RECORD_VERSION,
    keyId: input.keyId,
    date: input.date,
    usage: input.usage,
    costKrw: input.costKrw,
    answered: input.answered,
    cites: input.cited.filter((c) => !withheld.has(citeKey(c))).map((c) => ({ kind: c.kind, slug: c.slug, pid: c.pid })),
  };
}

const citeKey = (c: { kind: SourceKind; slug: string; pid: string }) => `${c.kind}\u0000${c.slug}\u0000${c.pid}`;
