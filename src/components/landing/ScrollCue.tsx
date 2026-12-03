"use client";

import type { MouseEvent } from "react";
import { useSyncExternalStore } from "react";
import { useMediaQuery } from "@/components/shell/useMediaQuery";
import { getScrollY, subscribeScroll } from "./scrollStore";

/**
 * 첫 화면 아래쪽의 단서. 화면 하나를 채운 hero 아래에 내용이 더 있다는 것을 알리고, 눌러서 첫 장면으로
 * 내려가는 실제 링크다(`#scene-<slug>` 라서 JS 가 없어도 간다). 자리는 hero 안에 미리 잡혀 있어
 * 나타나거나 사라져도 레이아웃이 움직이지 않는다. 스크롤을 시작하면 옅어지고(opacity 만), 키보드 포커스를
 * 받으면 다시 보인다. 움직임을 줄인 설정에서는 화살표가 움직이지 않는다(CSS).
 */
export default function ScrollCue({ targetId, label }: { targetId: string; label: string }) {
  const scrolled = useSyncExternalStore(
    subscribeScroll,
    () => getScrollY() > 24,
    () => false,
  );
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)", true);

  const jump = (event: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(targetId);
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  };

  return (
    <a href={`#${targetId}`} className="landing-cue" data-scrolled={scrolled} onClick={jump}>
      <span>{label}</span>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
        <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}
