"use client";

import { useEffect, useState } from "react";
import { MoonIcon, SunIcon, SystemIcon } from "./icons";

type Theme = "light" | "dark" | "system";

/**
 * 레일에 들어가는 아이콘 전용 테마 토글.
 *
 * ThemeToggle.tsx와 저장 키(localStorage "theme" + cookie)·순환 순서를
 * 똑같이 맞춘다 — 상태가 같은 곳에 쓰이므로 두 토글이 서로 다른 값을
 * 기억하면 안 된다. 레일은 작은 정사각 아이콘 자리라 그 컴포넌트를 그대로
 * 재사용하는 대신(고정폭 80px 텍스트형이라 맞지 않는다) 같은 로직만 가져온다.
 */
export default function RailThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const storedTheme = localStorage.getItem("theme") as Theme | null;
    if (storedTheme) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(storedTheme);
    } else {
      const cookieTheme = document.cookie
        .split("; ")
        .find((row) => row.startsWith("theme="))
        ?.split("=")[1] as Theme | undefined;
      if (cookieTheme) setTheme(cookieTheme);
    }
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const root = document.documentElement;
    localStorage.setItem("theme", theme);
    document.cookie = `theme=${theme}; path=/; max-age=31536000`;
    if (theme === "system") {
      const systemPrefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.setAttribute("data-theme", systemPrefersDark ? "dark" : "light");
    } else {
      root.setAttribute("data-theme", theme);
    }
  }, [theme, mounted]);

  useEffect(() => {
    if (!mounted || theme !== "system") return;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (e: MediaQueryListEvent) => {
      document.documentElement.setAttribute("data-theme", e.matches ? "dark" : "light");
    };
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, [theme, mounted]);

  const cycleTheme = () => {
    setTheme((current) => {
      if (current === "light") return "dark";
      if (current === "dark") return "system";
      return "light";
    });
  };

  const label = { light: "라이트 모드", dark: "다크 모드", system: "시스템 테마" }[theme];
  const Icon = { light: SunIcon, dark: MoonIcon, system: SystemIcon }[theme];

  if (!mounted) {
    return <div className="shell-rail-icon" aria-hidden="true" />;
  }

  return (
    <button
      type="button"
      onClick={cycleTheme}
      className="shell-rail-icon"
      aria-label={`현재: ${label} (클릭하여 전환)`}
    >
      <Icon />
      <span className="shell-tooltip" role="tooltip">
        {label}
      </span>
    </button>
  );
}
