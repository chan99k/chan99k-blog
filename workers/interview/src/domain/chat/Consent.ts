/**
 * 첫 질문 전의 두 동의(ADR-045 결정 5). 따로 받는다.
 * - transfer: 질문(과 질문에 붙인 글의 부분, 함께 보내는 지난 대화)이 해외의 AI 서비스로 전송된다
 * - records: 이용 기록이 남는다. 초대 링크별 질문 수, 토큰과 비용, 일 단위 날짜, 답이 인용한 글과 문단을 90일 동안
 *   남기고, 답하지 못한 질문은 누가 물었는지 떼고 문장과 주 단위 날짜만 90일 동안 남긴다(전화번호나 이메일 모양이면 남기지 않는다)
 *
 * 저장 위치는 초대 레코드다(PR 의 소유자 결정 항목. 대안은 브라우저 저장소).
 * 레코드에 두면 동의한 시각이 서버에 증거로 남고, 레코드와 함께 초대가 만료된 날부터 90일 뒤에 지워진다.
 * 동의 판의 문구는 화면 조각이 CONSENT_TEXT 를 쓴다(한곳에서 고친다).
 */
export interface ChatConsent {
  /** 동의한 시각(ISO). 없으면 동의하지 않았다 */
  transferAt?: string;
  recordsAt?: string;
}

export type ConsentItem = "transfer" | "records";

/**
 * 동의 판의 두 항목 문구. 위 정의와 같은 내용이다. transfer 는 소유자가 확정한 문구다(C9K-472, 2026-12-04).
 * "최대 세 문단"은 Selection.ts 의 MAX_SELECTION_PARAGRAPHS 와 같아야 한다(테스트가 본다)
 */
export const CONSENT_TEXT: Record<ConsentItem, string> = {
  transfer:
    "질문과 질문에 붙인 글의 부분(최대 세 문단), 이 대화의 앞선 질문과 답이, 답을 만들기 위해 해외의 AI 서비스(Anthropic)로 전송됩니다.",
  records:
    "질문마다 사용한 토큰과 비용, 일 단위 날짜, 답이 인용한 글과 문단이 90일 동안 기록됩니다. " +
    "답하지 못한 질문은 누가 물었는지 떼고 문장과 주 단위 날짜만 남기며, 그 주가 시작한 날부터 90일 안에 지웁니다. " +
    "질문과 답의 본문은 남기지 않습니다. 초대 링크별 질문 수와 동의한 시각은 초대 링크의 기록에 남고 초대가 만료된 날부터 90일 뒤에 지웁니다. " +
    "달마다의 채팅 비용 합계는 초대 링크와 이어지지 않는 숫자로 계속 보관합니다.",
};

/**
 * 자유 질문을 열 수 있는가. 두 항목 모두 필요하다. 전송에 동의하지 않으면 모델을 부를 수 없고,
 * 기록에 동의하지 않으면 턴 한도를 셀 수 없다(턴 수가 곧 이용 기록이다).
 */
export function canAsk(consent: ChatConsent | undefined): boolean {
  return Boolean(consent?.transferAt && consent?.recordsAt);
}

/** 동의 항목을 반영한다. 이미 동의한 항목의 시각은 바꾸지 않는다(처음 동의한 시각이 증거다) */
export function withConsent(
  consent: ChatConsent | undefined,
  items: readonly ConsentItem[],
  now: Date,
): ChatConsent {
  const at = now.toISOString();
  const next: ChatConsent = { ...consent };
  if (items.includes("transfer")) next.transferAt = consent?.transferAt ?? at;
  if (items.includes("records")) next.recordsAt = consent?.recordsAt ?? at;
  return next;
}
