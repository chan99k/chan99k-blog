/**
 * 첫 질문 전의 두 동의(ADR-045 결정 5). 질문이 해외 AI 서비스로 전송된다는 것(transfer)과
 * 이용 횟수와 인용된 글이 기록된다는 것(records)을 따로 받는다.
 *
 * 저장 위치는 초대 레코드다(PR 의 소유자 결정 항목. 대안은 브라우저 저장소).
 * 레코드에 두면 동의한 시각이 서버에 증거로 남고, 레코드와 함께 90일 뒤에 지워진다.
 */
export interface ChatConsent {
  /** 동의한 시각(ISO). 없으면 동의하지 않았다 */
  transferAt?: string;
  recordsAt?: string;
}

export type ConsentItem = "transfer" | "records";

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
