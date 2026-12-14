import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getServerLocale } from "@/app/_lib/viewer";
import { KeyboardShortcuts } from "@/components/layout/KeyboardShortcuts";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { t } from "@/shared/i18n";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const siteName = t(locale, "site.name");
  const tagline = t(locale, "site.tagline");
  return {
    title: `${siteName} — ${tagline}`,
    description: tagline,
  };
}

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

export default async function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  const locale = await getServerLocale();

  return (
    <html lang={locale} suppressHydrationWarning>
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
