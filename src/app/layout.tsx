import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getServerLocale } from "@/app/_lib/viewer";
import { KeyboardShortcuts } from "@/components/layout/KeyboardShortcuts";
import { ThemeProvider } from "@/components/layout/ThemeProvider";
import { Toaster, TooltipProvider } from "@/components/ui";
import { safeGetPublicSiteConfig } from "@/shared/branding";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { settings, branding } = await safeGetPublicSiteConfig();
  const siteName = settings.siteName;
  const tagline = settings.tagline;
  const description = settings.seoDescription || settings.description || tagline;
  const faviconUrl = branding.assets.favicon?.url ?? "/icon.svg";
  const ogImageUrl = branding.assets.og_image?.url ?? null;

  return {
    title: `${siteName} — ${tagline}`,
    description,
    ...(settings.seoKeywords ? { keywords: settings.seoKeywords } : {}),
    icons: {
      icon: faviconUrl,
      shortcut: faviconUrl,
    },
    ...(ogImageUrl
      ? {
          openGraph: {
            title: `${siteName} — ${tagline}`,
            description,
            images: [{ url: ogImageUrl }],
          },
          twitter: {
            card: "summary_large_image",
            title: `${siteName} — ${tagline}`,
            description,
            images: [ogImageUrl],
          },
        }
      : {}),
  };
}

const THEME_INIT_SCRIPT = `
(() => {
  try {
    const stored = localStorage.getItem("hellopit:theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = stored === "dark" || (stored !== "light" && prefersDark);
    const root = document.documentElement;
    root.classList.toggle("dark", isDark);
    root.dataset.theme = isDark ? "dark" : "light";
    root.style.colorScheme = isDark ? "dark" : "light";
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
      <body className="min-h-screen bg-[var(--hp-bg)] text-[var(--hp-text-primary)] antialiased">
        <ThemeProvider>
          <TooltipProvider delayDuration={250}>
            <KeyboardShortcuts />
            {children}
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
