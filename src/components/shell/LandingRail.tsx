"use client";

import { useEffect, useRef, useState } from "react";
import { readOwnerHint } from "@/lib/ownerHint";
import { MenuIcon } from "./icons";
import LeftRail from "./LeftRail";
import { focusAfterCollapse, focusAfterExpand, spotOf, viaOfClick, type RailVia } from "./railFocus";
import { useDismiss } from "./useDismiss";
import { useOwnerHint } from "./useOwnerHint";

/**
 * 첫 화면의 레일. 방문자에게는 숨겨 두고 왼쪽 위 손잡이로 편다(C9K-419 결정 7).
 * 소유자에게는 처음부터 펴 둔다. 로그인하고 돌아온 화면에서 소유자 메뉴가 손잡이 뒤에 숨지 않게 한다.
 *
 * 펴면 레일이 본문 위에 겹치지 않고 본문이 레일 폭만큼 비켜난다. 접는 길은 레일 맨 위의
 * 접기 버튼이고, 방문자가 손잡이로 편 레일은 Esc 와 레일 바깥 클릭으로도 접힌다.
 * 폰에는 레일이 없고 상단바의 메뉴가 같은 일을 하므로 손잡이도 md 이상에서만 보인다.
 *
 * 보이고 감추는 일은 CSS 가 한다(globals.css 의 data-landing 규칙). 레일과 손잡이를 늘 둘 다
 * 그려 두고, 직접 고르기 전("auto")에는 `<html data-owner>` 로 가른다. 그 속성은 layout.tsx 의
 * 인라인 스크립트가 첫 페인트 전에 심는다. 정적 HTML 은 방문자가 소유자인지 모르므로, React 가
 * 하이드레이션 뒤에 레일을 끼워 넣으면 소유자의 화면이 레일 폭만큼 튄다.
 */
export default function LandingRail() {
  const owner = useOwnerHint();
  // 이번 방문에서 직접 고른 것. null 이면 아직 고르지 않았다(소유자는 펴짐, 방문자는 접힘)
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? owner;
  const state = choice === null ? "auto" : choice ? "open" : "closed";

  const navRef = useRef<HTMLElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  // 키보드로 펴고 접을 때 포커스가 갈 곳(판정은 railFocus.ts). 마우스로 할 때는 옮기지 않는다. 펴면 레일의 첫 버튼, 접으면 손잡이다. 누르던 요소가 display:none 이
  // 되면 포커스가 body 로 떨어져, 다음 Tab 이 본문 첫 링크로 간다. 바뀐 화면이 그려진 뒤에야 줄 수 있어 효과로 준다
  const focusAfter = useRef<"handle" | "rail" | null>(null);
  useEffect(() => {
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === "handle") handleRef.current?.focus();
    else if (target === "rail") navRef.current?.querySelector<HTMLElement>("button, a")?.focus();
  }, [choice]);

  // 포커스가 있던 곳은 접는 순간에 읽는다. 효과가 돌 때는 접힌 레일 안의 요소가 display:none 이 되어 포커스가 이미 body 로 떨어졌을 수 있다
  const collapse = (via: RailVia) => {
    const spot = spotOf(document.activeElement, document.body, navRef.current);
    focusAfter.current = focusAfterCollapse(via, spot);
    setChoice(false);
  };
  // 바깥을 눌러 접을 때는 포커스를 옮기지 않는다. 누른 곳이 포커스를 가져간다
  useDismiss(choice === true && !owner, (reason) => collapse(reason === "escape" ? "keyboard" : "pointer"), [navRef]);

  // 속성은 로드할 때 한 번 심긴다. 그 뒤 쿠키가 생기거나 사라졌으면 지금의 쿠키로 맞춘다.
  // useOwnerHint 의 값으로 맞추지 않는다. 하이드레이션 렌더의 값은 서버 스냅숏(false)이라
  // 인라인 스크립트가 심은 속성을 한 번 지우게 된다
  useEffect(() => {
    const root = document.documentElement;
    if (readOwnerHint()) root.setAttribute("data-owner", "1");
    else root.removeAttribute("data-owner");
  }, [owner]);

  return (
    <>
      <button
        ref={handleRef}
        type="button"
        className="shell-handle hidden md:flex"
        data-landing={state}
        aria-label="메뉴 열기"
        aria-expanded={open}
        onClick={(e) => {
          focusAfter.current = focusAfterExpand(viaOfClick(e.detail));
          setChoice(true);
        }}
      >
        <MenuIcon />
      </button>
      <LeftRail navRef={navRef} panel={null} chatBar landingState={state} onCollapse={(via) => collapse(via)} />
    </>
  );
}
