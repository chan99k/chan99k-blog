/**
 * Esc 한 번은 한 겹만 닫는다(C9K-444). 먼저 닫은 쪽이 이벤트에 표시를 남기고, 뒤따르는 리스너는 표시를 보고 건너뛴다.
 * 표시는 `defaultPrevented` 다. 리스너를 어떤 순서로 등록했는지와 무관하게, 같은 이벤트를 받는 쪽이면 읽을 수 있다.
 * (document 리스너는 DOM 전파상 window 리스너보다 먼저 받는다. 이 규칙은 그 전파 순서에도 기대지 않는다.)
 */
export function claimEscape(e: Pick<Event, "preventDefault">): void {
  e.preventDefault();
}

/** 다른 겹이 이미 이 Esc 를 닫는 데 썼는가 */
export function isEscapeClaimed(e: Pick<Event, "defaultPrevented">): boolean {
  return e.defaultPrevented;
}
