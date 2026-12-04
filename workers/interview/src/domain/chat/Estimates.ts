/**
 * 채팅(조각 5, C9K-432)이 기대는 추정값을 한곳에 모은다.
 *
 * 2026-12-03 소유자 결정: 측정 조각(C9K-424)을 건너뛰고 추정값으로 시작한다. 아래 값은 모두 측정이 아니라
 * 가정이다. 측정값이 생기면 이 파일만 고친다. 다른 파일은 이 상수를 읽기만 하고 숫자를 따로 적지 않는다.
 *
 * 실제 비용 계산은 추정에 기대지 않는다. 턴이 끝나면 모델이 알려 준 토큰 수(입력, 출력, 캐시 읽기와 쓰기)에
 * 단가를 곱해 정산한다(ADR-045 결정 6). 추정이 쓰이는 곳은 세 군데다.
 * 1. 단가와 환율: 정산 금액 자체가 이 단가로 계산된다
 * 2. 턴을 시작할 때 미리 잡아 두는 금액(TURN_RESERVE_KRW, 첨부가 있으면 turnReserveKrw): 끝나면 실제 금액으로 바뀐다
 * 3. 묶음 크기 측정(CHARS_PER_TOKEN): 업로드 때 항상 붙는 자료의 토큰 수를 글자로 어림한다
 */

import { MAX_TOOL_ROUNDS } from "./ChatLimits";
import { MAX_SELECTION_PARAGRAPH_CHARS, MAX_SELECTION_PARAGRAPHS } from "./Selection";

/** 모델. 면접(ClaudeInterviewerModel)과 같은 모델이다 */
export const CHAT_MODEL = "claude-sonnet-5";

/**
 * 추정: 단가. 입력 100만 토큰당 2달러, 출력 10달러. BudgetPolicy 의 분류 어림(2026-12-03)과 같은 값이다.
 * 캐시 읽기는 입력의 0.1배, 캐시 쓰기는 입력의 1.25배로 가정했다(5분 캐시 기준).
 */
export const PRICE_USD_PER_MTOK = {
  input: 2,
  output: 10,
  cacheRead: 0.2,
  cacheWrite: 2.5,
} as const;

/** 추정: 환율. 1달러 1,400원 */
export const KRW_PER_USD = 1400;

/**
 * 추정: 한글 글자 하나를 토큰 하나로 본다. 실제로는 이보다 적게 나오는 편이라 크기를 크게 잡는 쪽(보수적)이다.
 * 업로드 스크립트(workers/interview/scripts/corpus-plan.mjs)에 같은 값의 사본이 있다. 이 파일이 SSOT 다.
 */
export const CHARS_PER_TOKEN = 1;

/**
 * 추정: AI Gateway 를 거쳐도 Anthropic 프롬프트 캐시가 적중한다고 가정한다. 항상 붙는 묶음에 cache_control 을
 * 단다. 적중하지 않아도 정산은 실제 토큰으로 하므로 금액이 틀리지는 않고, 한 턴이 비싸질 뿐이다.
 * 아래 값은 TURN_RESERVE_KRW 를 고르는 데만 썼다.
 */
export const ASSUMED_CACHE_HIT = true;

/**
 * 추정: 한 턴의 원가. 묶음 2만 토큰, 섹션 두 번 가져오기(호출 세 번), 출력 600토큰씩을 최악으로 잡으면
 * 캐시가 전혀 맞지 않을 때 입력 약 7만 8천 토큰(약 218원)과 출력 1,800토큰(약 25원)으로 약 243원이다.
 * 캐시가 맞으면 약 40원 안팎으로 본다. 미리 잡는 금액은 최악을 덮는 250원이다.
 * 첨부가 없을 때의 예약액이다. 첨부가 있으면 turnReserveKrw 가 그 길이만큼 늘린다.
 */
export const TURN_RESERVE_KRW = 250;

/**
 * 첨부(선택한 문단)가 한 턴에서 모델에 실려 가는 횟수. 첨부는 첫 user 차례에 들어가 캐시되지 않고, 도구를 부를 때마다
 * 대화 전체를 다시 보내므로 호출 수(도구 라운드 + 마지막 답)만큼 입력으로 센다
 */
export const SELECTION_SENT_TIMES = MAX_TOOL_ROUNDS + 1;

/** 첨부 글자 수의 상한. 세 문단 모두 문단 상한까지 고른 경우다 */
export const MAX_SELECTION_CHARS = MAX_SELECTION_PARAGRAPHS * MAX_SELECTION_PARAGRAPH_CHARS;

/**
 * 턴 예약액(원). 첨부가 없으면 TURN_RESERVE_KRW 이고, 첨부 글자 수에 비례해 늘린다(2026-12-04 소유자 결정, C9K-472).
 * 늘리는 양은 첨부 글자를 토큰으로 어림해(CHARS_PER_TOKEN) 캐시 없는 입력 단가로 SELECTION_SENT_TIMES 번 보낸 값이고,
 * 원 단위로 올린다. 글자 수는 0 과 MAX_SELECTION_CHARS 사이로 자른다. 그래서 예약액의 상한은 turnReserveKrw(MAX_SELECTION_CHARS)
 * (3,000자면 250 + 26 = 276원)다. 정산은 실제 토큰으로 하므로(ADR-045 결정 6) 이 값은 상한 판정에만 쓰인다
 */
export function turnReserveKrw(attachedChars = 0): number {
  const chars = Number.isFinite(attachedChars) ? Math.min(Math.max(0, attachedChars), MAX_SELECTION_CHARS) : 0;
  const tokens = Math.ceil(chars / CHARS_PER_TOKEN) * SELECTION_SENT_TIMES;
  return TURN_RESERVE_KRW + Math.ceil((tokens * PRICE_USD_PER_MTOK.input * KRW_PER_USD) / 1_000_000);
}

/**
 * 추정: A2UI 공식 React 렌더러는 쓰지 않는다고 가정한다(정적 빌드에서 도는지, 번들 크기를 확인하지 못했다).
 * 서버는 화면 구성을 부품 목록(ChatAnswer)으로 보내고, 렌더러를 고르는 일은 브라우저가 한다.
 * 공식 렌더러가 쓸 만하다고 확인되면 부품 목록을 A2UI 메시지로 옮기는 변환을 interfaces 에 더한다.
 */
export const A2UI_OFFICIAL_RENDERER = false;
