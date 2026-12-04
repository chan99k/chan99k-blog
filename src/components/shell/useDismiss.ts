"use client";

import { useEffect, useRef } from "react";
import { dismissOnEscape, registerAboveChat } from "./escapeLayer";

/** 키보드(Esc)로 닫았는가, 바깥을 눌러 닫았는가. 키보드로 닫을 때만 포커스를 돌려줄 일이 생긴다 */
export type DismissReason = "escape" | "outside";

/**
 * 떠 있는 것(펼친 레일, 겹쳐 뜬 패널, 소유자 메뉴)을 Esc 와 바깥 클릭으로 닫는다.
 * `inside` 로 준 요소들 안을 누른 것은 바깥이 아니다.
 * `aboveChat` 는 대화창 위에 뜨는 겹(소유자 메뉴, 겹친 패널)이다. 열려 있는 동안 ChatBar 가 Esc 를 양보해
 * 이 겹이 대화창보다 먼저 닫힌다(C9K-454).
 */
export function useDismiss(
  active: boolean,
  onDismiss: (reason: DismissReason) => void,
  inside: ReadonlyArray<React.RefObject<HTMLElement | null>>,
  options: { aboveChat?: boolean } = {},
): void {
  const aboveChat = options.aboveChat === true;
  // 호출부가 매 렌더 새 함수와 새 배열을 넘겨도 리스너를 다시 걸지 않는다
  const latest = useRef({ onDismiss, inside });
  useEffect(() => {
    latest.current = { onDismiss, inside };
  });

  useEffect(() => {
    if (!active) return;
    const unregister = aboveChat ? registerAboveChat() : undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      // Esc 한 번은 한 겹만 닫는다(C9K-444). 먼저 닫은 겹이 있으면 건너뛰고, 닫으면 표시해 뒤따르는 처리(입력 칸 blur 등)가 건너뛰게 한다
      dismissOnEscape(e, () => latest.current.onDismiss("escape"));
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (latest.current.inside.some((ref) => ref.current?.contains(target))) return;
      latest.current.onDismiss("outside");
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      unregister?.();
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [active, aboveChat]);
}
