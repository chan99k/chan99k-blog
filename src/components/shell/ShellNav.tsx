"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { panelOpenByDefault, type PanelView } from "@/lib/routeInfo";
import LeftRail from "./LeftRail";
import MenuPanel, { type PanelMode } from "./MenuPanel";
import { useDismiss } from "./useDismiss";
import { useMediaQuery } from "./useMediaQuery";
import { usePanelOpen } from "./usePanelOpen";
import { useShellPathname } from "./useShellPathname";

/** 이 폭부터 패널이 본문을 옆으로 민다. 그 아래에서는 밀지 않고 겹친다(C9K-407 결정 2). globals.css 의 값과 같아야 한다 */
const DOCK_QUERY = "(min-width: 1100px)";
/** 레일 버튼에서 패널로 마우스를 옮기는 사이에 패널이 사라지지 않게 두는 틈 */
const PEEK_LEAVE_MS = 160;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * 레일과 메뉴 패널, 그리고 둘을 잇는 여닫기(C9K-407 결정 1, 2).
 *
 * 여닫는 길은 셋이다: 레일 맨 위 버튼, `[` 키(입력 중이 아닐 때), 패널 오른쪽 가장자리의 손잡이.
 * 접힌 채로 레일 버튼에 마우스를 올리면 패널이 본문 위에 잠깐 떠서 보이고, 누르면 고정된다.
 */
export default function ShellNav({ view, chatBar }: { view: PanelView | null; chatBar: boolean }) {
  const pathname = useShellPathname();
  const wide = useMediaQuery(DOCK_QUERY, true);
  const [open, setOpen] = usePanelOpen(panelOpenByDefault(view));

  // 겹쳐 뜬 상태는 기억하지 않는다. 화면이 바뀌면 사라지도록 그 화면의 주소와 묶어 둔다
  const [floating, setFloating] = useState({ path: "", peek: false, pinned: false });
  const here = floating.path === pathname ? floating : { path: pathname, peek: false, pinned: false };

  const docked = view !== null && open && wide;
  const mode: PanelMode = docked ? "docked" : here.peek || here.pinned ? "overlay" : "hidden";

  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const leaveTimer = useRef<number | undefined>(undefined);

  const clearFloating = useCallback(
    () => setFloating({ path: pathname, peek: false, pinned: false }),
    [pathname],
  );

  const toggle = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    if (window.matchMedia(DOCK_QUERY).matches) {
      setOpen(!open);
      clearFloating();
    } else {
      setFloating((prev) => ({
        path: pathname,
        peek: false,
        pinned: !(prev.path === pathname && prev.pinned),
      }));
    }
  }, [open, setOpen, pathname, clearFloating]);

  const collapse = useCallback(() => {
    if (window.matchMedia(DOCK_QUERY).matches) setOpen(false);
    clearFloating();
  }, [setOpen, clearFloating]);

  const peekStart = () => {
    window.clearTimeout(leaveTimer.current);
    if (!docked) setFloating((prev) => ({ path: pathname, peek: true, pinned: prev.path === pathname && prev.pinned }));
  };
  const peekEnd = () => {
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => {
      setFloating((prev) => (prev.peek ? { ...prev, peek: false } : prev));
    }, PEEK_LEAVE_MS);
  };
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // 겹쳐서 고정한 패널은 Esc 와 바깥 클릭으로 접는다. 자리를 차지한(docked) 패널은 접지 않는다
  useDismiss(mode === "overlay" && here.pinned, clearFloating, [panelRef, navRef], { aboveChat: true });

  const hasPanel = view !== null;
  useEffect(() => {
    if (!hasPanel) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasPanel, toggle]);

  return (
    <>
      <LeftRail
        navRef={navRef}
        chatBar={chatBar}
        panel={
          view
            ? {
                expanded: docked || here.pinned,
                onToggle: toggle,
                onHoverStart: peekStart,
                onHoverEnd: peekEnd,
                buttonRef,
              }
            : null
        }
      />
      {view && (
        <MenuPanel
          view={view}
          mode={mode}
          panelRef={panelRef}
          onCollapse={collapse}
          onMouseEnter={() => window.clearTimeout(leaveTimer.current)}
          onMouseLeave={peekEnd}
        />
      )}
    </>
  );
}
