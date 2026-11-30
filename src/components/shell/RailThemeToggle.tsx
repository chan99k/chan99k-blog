"use client";

import { MoonIcon, SunIcon, SystemIcon } from "./icons";
import { THEME_LABELS, useTheme } from "./useTheme";

/**
 * 레일에 들어가는 아이콘 전용 테마 토글.
 *
 * 레일은 작은 정사각 아이콘 자리라 ThemeToggle.tsx를 그대로 재사용하는 대신
 * (고정폭 80px 텍스트형이라 맞지 않는다) 같은 로직(useTheme)만 쓴다.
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
