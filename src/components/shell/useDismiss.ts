"use client";

import { useEffect, useRef } from "react";
import { claimEscape } from "./escapeLayer";

/** 키보드(Esc)로 닫았는가, 바깥을 눌러 닫았는가. 키보드로 닫을 때만 포커스를 돌려줄 일이 생긴다 */
export type DismissReason = "escape" | "outside";

/**
 * 떠 있는 것(펼친 레일, 겹쳐 뜬 패널, 소유자 메뉴)을 Esc 와 바깥 클릭으로 닫는다.
 * `inside` 로 준 요소들 안을 누른 것은 바깥이 아니다.
 */
export function useDismiss(
  active: boolean,
  onDismiss: (reason: DismissReason) => void,
  inside: ReadonlyArray<React.RefObject<HTMLElement | null>>,
): void {
  // 호출부가 매 렌더 새 함수와 새 배열을 넘겨도 리스너를 다시 걸지 않는다
  const latest = useRef({ onDismiss, inside });
  useEffect(() => {
    latest.current = { onDismiss, inside };
  });

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc 한 번은 한 겹만 닫는다(C9K-444). 닫았다고 표시해 두면 채팅 입력 칸의 blur 같은 뒤따르는 처리가 건너뛴다
      claimEscape(e);
      latest.current.onDismiss("escape");
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (latest.current.inside.some((ref) => ref.current?.contains(target))) return;
      latest.current.onDismiss("outside");
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [active]);
}
