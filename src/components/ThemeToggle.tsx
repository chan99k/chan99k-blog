"use client";

import { useState, useEffect } from "react";

type Theme = "light" | "dark" | "system";

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  const [mounted, setMounted] = useState(false);

  // 초기 테마 로드 (localStorage 우선, 없으면 cookie)
  // 저장소가 막힌 환경에서는 접근만으로 SecurityError 가 나므로 try 로 감싼다. 못 읽으면 system 이다
  useEffect(() => {
    let saved: string | null | undefined = null;
    try {
      saved = localStorage.getItem("theme");
    } catch {
      // 저장소가 막혔다. 쿠키를 본다
    }
    if (!saved) {
      try {
        saved = document.cookie
          .split("; ")
          .find((row) => row.startsWith("theme="))
          ?.split("=")[1];
      } catch {
        // 쿠키도 막혔다
      }
    }
    if (saved === "light" || saved === "dark" || saved === "system") {
      // hydration-safe mounted 가드: 저장된 테마를 마운트 후 1회 동기화.
      // 의도된 단발성 재렌더 (frontend.md 다크모드 패턴)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(saved);
    }
    setMounted(true);
  }, []);

  // data-theme 속성 및 저장소 업데이트
  useEffect(() => {
    if (!mounted) return;

    const root = document.documentElement;

    // localStorage + cookie에 저장. 실패해도 state 가 이 탭의 선택을 들고 있다
    try {
      localStorage.setItem("theme", theme);
    } catch {
      // 무시한다
    }
    try {
      document.cookie = `theme=${theme}; path=/; max-age=31536000`;
    } catch {
      // 무시한다
    }

    if (theme === "system") {
      const systemPrefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.setAttribute("data-theme", systemPrefersDark ? "dark" : "light");
    } else {
      root.setAttribute("data-theme", theme);
    }
  }, [theme, mounted]);

  // system 모드일 때 OS 테마 변경 감지
  useEffect(() => {
    if (!mounted || theme !== "system") return;

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (e: MediaQueryListEvent) => {
      const root = document.documentElement;
      root.setAttribute("data-theme", e.matches ? "dark" : "light");
    };

    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [theme, mounted]);

  // 순환: light → dark → system
  const cycleTheme = () => {
    setTheme((current) => {
      if (current === "light") return "dark";
      if (current === "dark") return "system";
      return "light";
    });
  };

  // 아이콘 매핑
  const icon = {
    light: "☀️",
    dark: "🌙",
    system: "💻",
  }[theme];

  const label = {
    light: "라이트 모드",
    dark: "다크 모드",
    system: "시스템 테마",
  }[theme];

  // 하이드레이션 전 렌더링하지 않음 (FOUC 방지는 inline script가 담당)
  if (!mounted) {
    return (
      <button
        aria-label="테마 전환"
        style={{
          fontFamily: "var(--font-label)",
          fontSize: "16px",
          background: "transparent",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          padding: "6px 12px",
          cursor: "pointer",
          color: "var(--text-secondary)",
          transition: "all 150ms ease",
          width: "80px",
          height: "32px",
        }}
      >
        <span style={{ opacity: 0 }}>💻</span>
      </button>
    );
  }

  return (
    <button
      onClick={cycleTheme}
      aria-label={`현재: ${label} (클릭하여 전환)`}
      title={`현재: ${label}`}
      style={{
        fontFamily: "var(--font-label)",
        fontSize: "16px",
        background: "transparent",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius-sm)",
        padding: "6px 12px",
        cursor: "pointer",
        color: "var(--text-secondary)",
        transition: "all 150ms ease",
        display: "flex",
        alignItems: "center",
        gap: "6px",
        height: "32px",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = "var(--accent)";
        e.currentTarget.style.color = "var(--text-primary)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = "var(--border)";
        e.currentTarget.style.color = "var(--text-secondary)";
      }}
    >
      <span aria-hidden="true">{icon}</span>
    </button>
  );
}
