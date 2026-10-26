"use client";

import { useEffect, useState } from "react";

/**
 * localStorage에 접힘 상태를 기억하는 토글.
 *
 * try/catch로 감싼다 — 프라이빗 모드/쿠키 차단 환경에서 localStorage 접근이
 * 던질 수 있고, 그때도 화면은 기본값(펼침)으로 정상 렌더되어야 한다.
 */
export function useCollapsed(key: string, defaultValue = false) {
  const [collapsed, setCollapsed] = useState(defaultValue);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(key);
      // 마운트 후 저장된 접힘 상태를 1회 동기화하는 의도된 단발성 재렌더
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored !== null) setCollapsed(stored === "1");
    } catch {
      // 무시 — 기본값 유지
    }
    setMounted(true);
  }, [key]);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // 무시 — 저장 실패해도 이번 세션 토글 자체는 동작
      }
      return next;
    });
  };

  // mounted 전에는 기본값으로 렌더해 hydration mismatch를 피한다
  return { collapsed: mounted ? collapsed : defaultValue, toggle, mounted };
}
