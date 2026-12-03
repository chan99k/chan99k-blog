/**
 * Esc 한 번은 한 겹만 닫는다(C9K-444). 먼저 닫은 쪽이 이벤트에 표시를 남기고, 뒤따르는 쪽은 표시를 보고 건너뛴다.
 * 표시는 `defaultPrevented` 다.
 *
 * 순서는 전파 단계가 정한다. 입력 칸에서 난 keydown 은 input -> document -> window(bubble) 로 올라가고,
 * 닫는 쪽(useDismiss)은 document, 뒤따르는 쪽(ChatBar)은 window 에 걸려 있다. 리스너를 어느 쪽이 먼저
 * 등록했는지는 상관없지만, ChatBar 리스너를 document 나 capture 로 옮기면 이 보장이 깨진다.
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

export type ChatEscapeStep = "skip" | "closeSource" | "collapse" | "blur" | "none";

/**
 * ChatBar 의 Esc 단계. 다른 겹이 이미 이 Esc 를 닫았으면 건너뛴다(입력 칸 포커스도 그대로 둔다).
 * 아니면 출처 패널, 대화창, 입력 칸 blur 순이다.
 */
export function chatEscapeStep(
  claimed: boolean,
  conversation: { source: unknown; expanded: boolean },
  inputFocused: boolean,
): ChatEscapeStep {
  if (claimed) return "skip";
  if (conversation.source) return "closeSource";
  if (conversation.expanded) return "collapse";
  return inputFocused ? "blur" : "none";
}
