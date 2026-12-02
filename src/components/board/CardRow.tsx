"use client";

import { useRef } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/shell/icons";

/**
 * 묶음 글을 보여 주는 가로 줄. 가로로 넘기고, 양옆 버튼으로도 옮긴다(C9K-398 결정 8).
 * 버튼 없이도 가로 스크롤과 Tab 으로 모든 카드에 닿는다.
 */
export default function CardRow({ label, children }: { label: string; children: React.ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);

  const move = (direction: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <div className="card-row">
      <button type="button" className="card-row-nav" aria-label={`${label} 앞으로 넘기기`} onClick={() => move(-1)}>
        <ChevronLeftIcon />
      </button>
      <div ref={scroller} className="card-row-scroll" role="group" aria-label={label}>
        {children}
      </div>
      <button type="button" className="card-row-nav" aria-label={`${label} 뒤로 넘기기`} onClick={() => move(1)}>
        <ChevronRightIcon />
      </button>
    </div>
  );
}
