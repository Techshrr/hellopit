import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

export interface AuthShellProps {
  title: string;
  description: string;
  badgeText?: string;
  children: ReactNode;
}

export function AuthShell({ title, description, badgeText, children }: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-[var(--hp-bg)] text-[var(--hp-text)]">
      <header className="border-b border-[var(--hp-border)] bg-[var(--hp-surface)]">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between px-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-base font-bold tracking-tight text-[var(--hp-text)] no-underline"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-bold text-white dark:bg-slate-100 dark:text-slate-900">
              H
            </span>
            <span>HelloPit</span>
          </Link>

          <div className="flex items-center gap-2">
            <Link href="/" className="hp-btn hp-btn-ghost hp-btn-sm">
              返回社区
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center px-4 py-10">
        <section className="rounded-xl border border-[var(--hp-border)] bg-[var(--hp-surface)] p-6 shadow-sm sm:p-7">
          <header className="mb-5 border-b border-[var(--hp-border)] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-[var(--hp-text)]">
                {title}
              </h1>
              {badgeText ? (
                <span className="rounded-md bg-[var(--hp-accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--hp-accent-text)]">
                  {badgeText}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--hp-text-muted)]">
              {description}
            </p>
          </header>

          {children}
        </section>
      </main>

      <footer className="border-t border-[var(--hp-border)] bg-[var(--hp-surface)] py-4 text-center text-xs text-[var(--hp-text-muted)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <Link href="/legal/terms-of-service" className="hover:text-[var(--hp-text)] hover:underline">
            服务条款
          </Link>
          <Link href="/legal/privacy-policy" className="hover:text-[var(--hp-text)] hover:underline">
            隐私政策
          </Link>
          <Link href="/legal/acceptable-use-policy" className="hover:text-[var(--hp-text)] hover:underline">
            行为准则
          </Link>
          <Link href="/help" className="hover:text-[var(--hp-text)] hover:underline">
            帮助中心
          </Link>
          <span>© 2026 HelloPit</span>
        </div>
      </footer>
    </div>
  );
}
