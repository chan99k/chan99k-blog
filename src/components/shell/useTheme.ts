"use client";

import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark" | "system";

export const THEME_LABELS: Record<Theme, string> = {
  light: "라이트 모드",
  dark: "다크 모드",
  system: "시스템 테마",
};

/**
 * 셸의 테마 토글들(레일 아이콘, 폰 메뉴 행)이 함께 쓰는 테마 상태.
 *
 * 저장 키(localStorage "theme" + cookie)는 layout.tsx 의 인라인 스크립트가 읽는 것과 같다.
 *
 * 상태를 컴포넌트가 아니라 모듈에 둔다. 폰에서는 레일이 CSS로만 숨겨질 뿐 늘 마운트돼 있어
 * 레일 토글과 메뉴 행 토글이 동시에 살아 있다. 상태를 인스턴스마다 따로 두면 한쪽에서 바꾼 값이
 * 다른 쪽에 전달되지 않고, 낡은 쪽의 시스템 테마 리스너가 사용자가 고른 값을 덮어쓴다.
 * 시스템 테마 변경 리스너도 여기서 한 번만 걸어, 토글이 마운트되거나 사라져도 유지된다.
 */

const DARK_QUERY = "(prefers-color-scheme: dark)";
const THEME_ORDER: Theme[] = ["light", "dark", "system"];

const listeners = new Set<() => void>();
let current: Theme = "system";
let started = false;

function readStored(): Theme {
  const stored = localStorage.getItem("theme") as Theme | null;
  if (stored) return stored;
  const cookieTheme = document.cookie
    .split("; ")
    .find((row) => row.startsWith("theme="))
    ?.split("=")[1] as Theme | undefined;
  return cookieTheme ?? "system";
}

function apply(theme: Theme) {
  localStorage.setItem("theme", theme);
  document.cookie = `theme=${theme}; path=/; max-age=31536000`;
  const dark = theme === "system" ? window.matchMedia(DARK_QUERY).matches : theme === "dark";
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}

/** 처음 구독되는 시점(마운트 후)에 저장값을 읽고 시스템 테마 리스너를 한 번만 건다 */
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  current = readStored();
  apply(current);
  window.matchMedia(DARK_QUERY).addEventListener("change", (e) => {
    if (current === "system") {
      document.documentElement.setAttribute("data-theme", e.matches ? "dark" : "light");
    }
  });
}

function subscribe(callback: () => void) {
  start();
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): Theme {
  return current;
}

/** 서버와 하이드레이션 첫 렌더는 저장값을 모르므로 항상 system 으로 시작한다 */
function getServerSnapshot(): Theme {
  return "system";
}

function setTheme(next: Theme) {
  current = next;
  apply(next);
  listeners.forEach((listener) => listener());
}

function cycleTheme() {
  setTheme(THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length]);
}

/** 테스트용. 컴포넌트는 useTheme 을 쓴다 */
export const themeStore = { subscribe, getSnapshot, setTheme, cycleTheme };

const subscribeNever = () => () => {};

/**
 * `mounted`는 hydration-safe 가드다 — 마운트 전에는 저장된 값을 알 수 없다.
 */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  return { theme, mounted, cycleTheme };
}
