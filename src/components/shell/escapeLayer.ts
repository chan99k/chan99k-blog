/**
 * Esc 한 번은 한 겹만 닫는다(C9K-444). 먼저 닫은 쪽이 이벤트에 표시를 남기고, 뒤따르는 쪽은 표시를 보고 건너뛴다.
 * 표시는 `defaultPrevented` 다.
 *
 * 순서는 전파 단계가 정한다(C9K-454, 위에 뜬 겹부터 닫는다).
 *   1. window capture : ChatBar 의 출처 패널, 대화창 (가장 위, 본문을 inert 로 막는 거의 모달)
 *   2. document bubble: useDismiss (레일, 패널, 소유자 메뉴)
 *   3. window bubble  : ChatBar 의 입력 칸 blur (아무도 쓰지 않았을 때만)
 * 리스너를 어느 쪽이 먼저 등록했는지는 상관없다. 단계를 옮기면 이 보장이 깨진다.
 * 판단은 DOM 을 만지지 않는 순수 함수로 두어 컴포넌트 밖에서 시험한다.
 */

type EscapeEvent = Pick<KeyboardEvent, "key" | "defaultPrevented" | "preventDefault">;

/** useDismiss 의 keydown 처리. Esc 이고 아직 아무도 쓰지 않았으면 쓴 것으로 표시하고 닫는다. 닫았으면 true */
export function dismissOnEscape(e: EscapeEvent, onDismiss: () => void): boolean {
  if (e.key !== "Escape" || e.defaultPrevented) return false;
  e.preventDefault();
  onDismiss();
  return true;
}

/** ChatBar 가 capture 단계에서 닫는 겹. 위에 뜬 것부터 하나: 출처 패널, 대화창 */
export type ChatLayerStep = "closeSource" | "collapse" | "none";

/**
 * 위에 뜬 겹이 먼저 닫힌다(C9K-454). 출처 패널, 대화창은 window capture 에서 먼저 닫고 표시를 남겨,
 * 뒤이은 document 의 useDismiss(레일)가 건너뛰게 한다. 닫을 겹이 없으면 아무것도 하지 않아 Esc 는 레일로 내려간다.
 */
export function chatLayerStep(conversation: { source: unknown; expanded: boolean }): ChatLayerStep {
  if (conversation.source) return "closeSource";
  if (conversation.expanded) return "collapse";
  return "none";
}

export type ChatBlurStep = "skip" | "blur" | "none";

/**
 * 어느 겹도 이 Esc 를 쓰지 않았을 때만 입력 칸 포커스를 푼다(bubble 단계, 가장 마지막).
 * 레일 등이 이미 닫았으면 건너뛰어 입력 칸 포커스를 그대로 둔다.
 */
export function chatBlurStep(claimed: boolean, inputFocused: boolean): ChatBlurStep {
  if (claimed) return "skip";
  return inputFocused ? "blur" : "none";
}
