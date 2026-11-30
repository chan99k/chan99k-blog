"use client";

import { MoonIcon, SunIcon, SystemIcon } from "./icons";
import { THEME_LABELS, useTheme } from "./useTheme";

/**
 * 폰 메뉴 시트 안의 테마 전환 행. 폰에는 레일이 없어 테마를 바꿀 곳이 없었다.
 * 라이트, 다크, 시스템 순으로 순환하고, 현재 상태를 글자로 보여준다.
 */
export default function MenuThemeRow() {
  const { theme, mounted, cycleTheme } = useTheme();

  // 마운트 전에는 저장된 값을 모르므로 자리만 잡아 레이아웃이 튀지 않게 한다
  if (!mounted) return <div className="min-h-11" aria-hidden="true" />;

  const Icon = { light: SunIcon, dark: MoonIcon, system: SystemIcon }[theme];

  return (
    <button
      type="button"
      onClick={cycleTheme}
      className="flex min-h-11 w-full items-center gap-3 rounded-[var(--radius-md)] px-2 text-body text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      style={{ fontFamily: "var(--font-body)" }}
      aria-label={`테마: ${THEME_LABELS[theme]} (눌러서 전환)`}
    >
      <Icon />
      <span>테마</span>
      <span className="ml-auto text-meta text-[var(--text-muted)]">{THEME_LABELS[theme]}</span>
    </button>
  );
}
