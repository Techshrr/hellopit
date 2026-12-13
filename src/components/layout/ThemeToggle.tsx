"use client";

import { zhCN } from "@/shared/copy/zh-CN";
import { useTheme } from "./ThemeProvider";

export function ThemeToggle() {
  const { theme, mounted, toggleTheme } = useTheme();
  const label = !mounted
    ? zhCN.nav.themeDark
    : theme === "dark"
      ? zhCN.nav.themeLight
      : zhCN.nav.themeDark;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      data-testid="theme-toggle"
      aria-label="切换亮暗主题"
      className="inline-flex h-8 items-center rounded border border-neutral-300 bg-white px-2.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
    >
      {label}
    </button>
  );
}
