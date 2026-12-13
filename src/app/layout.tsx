import type { Metadata } from "next";
import type { ReactNode } from "react";
import { zhCN } from "@/shared/copy/zh-CN";
import "./globals.css";

export const metadata: Metadata = {
  title: `${zhCN.site.name} — ${zhCN.site.tagline}`,
  description: zhCN.site.tagline,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen bg-neutral-50 text-neutral-900 antialiased dark:bg-neutral-950 dark:text-neutral-100">
        {children}
      </body>
    </html>
  );
}
