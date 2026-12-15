"use client";

import { zhCN } from "@/shared/copy/zh-CN";
import { useTheme } from "./ThemeProvider";

export function ThemeToggle() {
  const { theme, mounted, toggleTheme } = useTheme();
  const isDark = mounted && theme === "dark";
  const label = !mounted
    ? zhCN.nav.themeDark
    : isDark
      ? zhCN.nav.themeLight
      : zhCN.nav.themeDark;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      data-testid="theme-toggle"
      aria-label={isDark ? "切换为日间模式" : "切换为夜间模式"}
      title={isDark ? "切换为日间模式" : "切换为夜间模式"}
      className="hp-btn hp-btn-secondary hp-btn-sm shrink-0 whitespace-nowrap"
    >
      {isDark ? (
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
