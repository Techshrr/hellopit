import type { Metadata } from "next";
import type { ReactNode } from "react";
import { KeyboardShortcuts } from "@/components/layout/KeyboardShortcuts";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { zhCN } from "@/shared/copy/zh-CN";
import "./globals.css";

export const metadata: Metadata = {
  title: `${zhCN.site.name} — ${zhCN.site.tagline}`,
  description: zhCN.site.tagline,
};

const THEME_INIT_SCRIPT = `
(() => {
  try {
    const stored = localStorage.getItem("hellopit:theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = stored === "dark" || (stored !== "light" && prefersDark);
    document.documentElement.classList.toggle("dark", isDark);
  } catch {}
})();
`.trim();

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-neutral-50 text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
        <ThemeProvider>
          <KeyboardShortcuts />
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
