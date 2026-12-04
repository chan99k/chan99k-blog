/**
 * Esc 한 번은 한 겹만 닫는다(C9K-444). 먼저 닫은 쪽이 이벤트에 표시를 남기고, 뒤따르는 쪽은 표시를 보고 건너뛴다.
 * 표시는 `defaultPrevented` 다.
 *
 * 위에 뜬 겹부터 닫는다(C9K-454). 최종 순서: 소유자 메뉴와 겹쳐 뜬 패널 -> 출처 패널 -> 대화창 -> 레일.
 * 순서는 전파 단계와, 대화창 위에 뜨는 겹의 등록(registerAboveChat)이 정한다.
 *   1. window capture : ChatBar 의 출처 패널, 대화창. 대화창 위에 뜬 겹(소유자 메뉴, 겹친 패널)이 열려 있으면 양보한다
 *   2. document bubble: useDismiss (위 겹, 레일)
 *   3. window bubble  : ChatBar 의 입력 칸 blur (아무도 쓰지 않았을 때만)
 * 리스너를 어느 쪽이 먼저 등록했는지는 상관없다. 단계를 옮기면 이 보장이 깨진다.
 * 판단은 DOM 을 만지지 않는 순수 함수로 두어 컴포넌트 밖에서 시험한다.
 */

type EscapeEvent = Pick<KeyboardEvent, "key" | "defaultPrevented" | "preventDefault" | "repeat">;

/**
 * useDismiss 의 keydown 처리. Esc 이고 아직 아무도 쓰지 않았으면 쓴 것으로 표시하고 닫는다. 닫았으면 true.
 * 키를 누르고 있어 반복되는 Esc 는 무시한다. 반복이 한 번에 여러 겹을 닫지 않게 한다(C9K-454)
 */
export function dismissOnEscape(e: EscapeEvent, onDismiss: () => void): boolean {
  if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return false;
  e.preventDefault();
  onDismiss();
  return true;
}

let aboveChatOpen = 0;

/** 대화창 위에 떠 있는 겹이 열렸음을 알린다. 돌려받은 함수로 닫혔음을 알린다. useDismiss 의 `aboveChat` 가 쓴다 */
export function registerAboveChat(): () => void {
  aboveChatOpen += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    aboveChatOpen -= 1;
  };
}

/** 대화창 위에 뜬 겹이 열려 있는가 */
export function isAboveChatOpen(): boolean {
  return aboveChatOpen > 0;
}

/** ChatBar 가 capture 단계에서 닫는 겹. 위에 뜬 것부터 하나: 출처 패널, 대화창 */
export type ChatLayerStep = "closeSource" | "collapse" | "none";

/**
 * 출처 패널, 대화창은 window capture 에서 레일(document)보다 먼저 닫고 표시를 남겨, 뒤이은 useDismiss 가 건너뛰게 한다.
 * 대화창 위에 뜬 겹이 열려 있으면 양보해 그 겹이 먼저 닫힌다. 닫을 겹이 없으면 아무것도 하지 않아 Esc 는 레일로 내려간다.
 */
export function chatLayerStep(
  conversation: { source: unknown; expanded: boolean },
  aboveChat = false,
): ChatLayerStep {
  if (aboveChat) return "none";
  if (conversation.source) return "closeSource";
  if (conversation.expanded) return "collapse";
  return "none";
}

export type ChatBlurStep = "skip" | "blur" | "none";

/**
 * 어느 겹도 이 Esc 를 쓰지 않았을 때만 입력 칸 포커스를 푼다(bubble 단계, 가장 마지막).
 * 레일 등이 이미 닫았으면 건너뛰어 입력 칸 포커스를 그대로 둔다. 반복 Esc 는 무시한다.
 */
export function chatBlurStep(claimed: boolean, inputFocused: boolean, repeat = false): ChatBlurStep {
  if (claimed || repeat) return "skip";
  return inputFocused ? "blur" : "none";
}

interface EscapeTarget {
  addEventListener(type: "keydown", listener: (e: KeyboardEvent) => void, capture?: boolean): void;
  removeEventListener(type: "keydown", listener: (e: KeyboardEvent) => void, capture?: boolean): void;
}

/**
 * ChatBar 의 Esc 리스너 둘을 건다. 등록 단계(capture, bubble)가 순서를 정하므로 한 곳에 모아 시험한다.
 * 돌려받은 함수로 둘 다 뗀다.
 */
export function installChatEscape(
  win: EscapeTarget,
  deps: {
    conversation: () => { source: unknown; expanded: boolean };
    closeSource: () => void;
    collapse: () => void;
    inputFocused: () => boolean;
    blur: () => void;
  },
): () => void {
  const onCapture = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || e.repeat || e.defaultPrevented) return;
    const step = chatLayerStep(deps.conversation(), isAboveChatOpen());
    if (step === "closeSource") {
      e.preventDefault();
      deps.closeSource();
    } else if (step === "collapse") {
      e.preventDefault();
      deps.collapse();
    }
  };
  const onBubble = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (chatBlurStep(e.defaultPrevented, deps.inputFocused(), e.repeat) === "blur") deps.blur();
  };
  win.addEventListener("keydown", onCapture, true);
  win.addEventListener("keydown", onBubble);
  return () => {
    win.removeEventListener("keydown", onCapture, true);
    win.removeEventListener("keydown", onBubble);
  };
}
