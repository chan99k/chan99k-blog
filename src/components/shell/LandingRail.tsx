"use client";

import { useRef, useState } from "react";
import { MenuIcon } from "./icons";
import LeftRail from "./LeftRail";
import { useDismiss } from "./useDismiss";

/**
 * 첫 화면의 레일. 숨겨 두고 왼쪽 위 손잡이로 편다(C9K-419 결정 7).
 *
 * 펴면 레일이 본문 위에 겹치지 않고 본문이 레일 폭만큼 비켜난다. 접는 길은 셋이다:
 * 레일 맨 위의 접기 버튼, Esc, 레일 바깥 클릭.
 * 폰에는 레일이 없고 상단바의 메뉴가 같은 일을 하므로 손잡이도 md 이상에서만 보인다.
 */
export default function LandingRail() {
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  useDismiss(open, () => setOpen(false), [navRef]);

  if (!open) {
    return (
      <button
        type="button"
        className="shell-handle hidden md:flex"
        aria-label="메뉴 열기"
        aria-expanded={false}
        onClick={() => setOpen(true)}
      >
        <MenuIcon />
      </button>
    );
  }
  return <LeftRail navRef={navRef} panel={null} chatBar onCollapse={() => setOpen(false)} />;
}
