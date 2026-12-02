"use client";

import { useEffect, useState } from "react";

/**
 * 글 상세의 읽기 진행 표시. 하단 상태줄에 있던 것을 화면 맨 위의 얇은 줄로 옮겼다
 * (C9K-412 결정 4, C9K-407 결정 11).
 */
export default function ReadingProgress() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      setProgress(scrollable <= 0 ? 1 : Math.min(1, Math.max(0, window.scrollY / scrollable)));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <div
      role="progressbar"
      aria-label="읽은 정도"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      className="shell-progress"
    >
      <div style={{ transform: `scaleX(${progress})` }} />
    </div>
  );
}
