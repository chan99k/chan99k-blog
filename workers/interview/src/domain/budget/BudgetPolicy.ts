import { KRW_PER_USD, PRICE_USD_PER_MTOK } from "../chat/Estimates";

/**
 * ADR-024 계층4, ADR-045 결정 6. 전 tier 합산 월 상한은 15,000원이고, 이것을 채팅과 면접 두 몫으로 나눈다.
 * 몫마다 따로 막으므로 두 몫의 합이 곧 합계 상한이다. 채팅 몫을 따로 지키는 이유: 채용담당자가 실패 화면을
 * 보는 쪽이 소유자의 면접이 막히는 쪽보다 비싼 사고다.
 */
export const MONTHLY_BUDGET_KRW = 15000;
export const CHAT_BUDGET_KRW = 10000;
export const INTERVIEW_BUDGET_KRW = 5000;

/** 면접(와 분류기) 몫이 찼는가. 면접 쪽 호출부가 쓴다 */
export function isBudgetExhausted(spentKrw: number): boolean {
  return spentKrw >= INTERVIEW_BUDGET_KRW;
}

/**
 * 채팅 몫이 찼는가. 이번 턴에 미리 잡을 금액(reserve)을 더해 넘으면 찼다고 본다. 두 몫의 합이 월 상한을
 * 넘는 경우도 막는다. 몫이 나뉘어 있어 보통은 걸리지 않지만, 면접 쪽이 정산 지연으로 몫을 넘겼을 때의 방어다.
 */
export function isChatBudgetExhausted(
  chatSpentKrw: number,
  interviewSpentKrw: number,
  reserveKrw: number,
): boolean {
  if (chatSpentKrw + reserveKrw > CHAT_BUDGET_KRW) return true;
  return chatSpentKrw + interviewSpentKrw + reserveKrw > MONTHLY_BUDGET_KRW;
}

/** 모델이 알려 준 토큰 수. 캐시 둘은 Anthropic 응답의 cache_read_input_tokens, cache_creation_input_tokens 다 */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const NO_USAGE: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
  };
}

/**
 * 실제 토큰 수로 계산한 금액(원). 소수 둘째 자리에서 올린다. 단가와 환율은 Estimates.ts 의 추정값이다.
 * 음수나 숫자가 아닌 값은 0 으로 본다(어댑터가 응답을 잘못 읽어도 금액이 음수가 되지 않게).
 */
export function costOfUsage(usage: TokenUsage): number {
  const n = (x: number) => (Number.isFinite(x) && x > 0 ? x : 0);
  const usd =
    (n(usage.input) * PRICE_USD_PER_MTOK.input +
      n(usage.output) * PRICE_USD_PER_MTOK.output +
      n(usage.cacheRead) * PRICE_USD_PER_MTOK.cacheRead +
      n(usage.cacheWrite) * PRICE_USD_PER_MTOK.cacheWrite) /
    1_000_000;
  return Math.ceil(usd * KRW_PER_USD * 100) / 100;
}

/** Slack 으로 알리는 소비 비율 */
export const ALERT_RATIOS = [0.8, 1] as const;
export type AlertRatio = (typeof ALERT_RATIOS)[number];

/**
 * 이번 정산으로 새로 넘은 알림 비율. 넘기 전 금액(before)이 비율 아래였고 넘은 뒤(after)가 비율 이상인 것만
 * 돌려준다. 같은 비율을 두 번 알리지 않으려는 것이다. KV 목록의 지연 때문에 동시 정산이 겹치면 한 번 빠지거나
 * 두 번 갈 수 있다. 알림은 관측용이라 이 정도는 받아들인다(막는 일은 isChatBudgetExhausted 가 한다).
 */
export function crossedAlerts(limitKrw: number, beforeKrw: number, afterKrw: number): AlertRatio[] {
  return ALERT_RATIOS.filter((r) => beforeKrw < limitKrw * r && afterKrw >= limitKrw * r);
}

/**
 * 면접 한 턴의 정액 어림. 채팅은 실제 토큰으로 정산하지만(ADR-045 결정 6) 면접 쪽 모델 어댑터는 아직
 * 토큰 수를 돌려주지 않아 이 어림이 남아 있다. 면접을 토큰 정산으로 옮기는 일은 후속이다
 */
export const COST_PER_TURN_KRW = 25;

/**
 * 턴 수를 금액으로 환산한다. 저장소는 턴을 세기만 하고, 거기에 값을 매기는 것은
 * 도메인의 일이다 — 단가가 바뀌면 어댑터가 아니라 여기만 고친다.
 */
export function costOfTurns(turns: number): number {
  return turns * COST_PER_TURN_KRW;
}

/**
 * 표현 후보 분류 한 번을 턴 몇 개로 치는가 (조각 7b). 분류는 세션 하나의 질문과 답을 한꺼번에
 * 보내고(최대 12,000자) 후보 세 개까지를 받아(출력 상한 4096 토큰) 면접 한 턴보다 입력과 출력이 크다.
 * 어림(2026-12-03, claude-sonnet-5 를 입력 100만 토큰당 2달러, 출력 10달러, 1달러 1,400원으로 계산):
 * 한글을 글자당 1토큰으로 보수적으로 잡으면 최악은 입력 약 13,000토큰과 출력 4,096토큰으로 약 94원,
 * 보통 면접(답 3~5개)은 약 25원이다. 최악을 덮도록 4턴(100원)으로 잡았다.
 * 채팅은 실제 토큰으로 정산한다(조각 5). 분류기를 토큰 정산으로 옮기면 이 어림을 걷는다.
 */
export const CLASSIFY_COST_TURNS = 4;
