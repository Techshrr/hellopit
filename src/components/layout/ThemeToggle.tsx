"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui";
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
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={toggleTheme}
      data-testid="theme-toggle"
      aria-label={isDark ? "切换为日间模式" : "切换为夜间模式"}
      title={isDark ? "切换为日间模式" : "切换为夜间模式"}
      className="h-10 w-10 shrink-0 whitespace-nowrap px-0 md:h-8 md:w-8 lg:w-auto lg:px-2.5"
    >
      {isDark ? (
        <Sun className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
      )}
      <span className="hidden lg:inline">{label}</span>
    </Button>
  );
}
