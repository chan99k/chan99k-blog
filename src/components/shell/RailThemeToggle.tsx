"use client";

import { MoonIcon, SunIcon, SystemIcon } from "./icons";
import { THEME_LABELS, useTheme } from "./useTheme";

/**
 * 레일에 들어가는 아이콘 전용 테마 토글.
 *
 * 레일은 작은 정사각 아이콘 자리라 아이콘만 그린다. 폰의 메뉴 행(MenuThemeRow)과
 * 같은 로직(useTheme)을 쓴다.
 */
export default function RailThemeToggle() {
  const { theme, mounted, cycleTheme } = useTheme();

  const label = THEME_LABELS[theme];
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
