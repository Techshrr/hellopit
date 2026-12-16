import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { SiteBrandMark } from "@/components/layout/SiteBrandMark";
import { Badge, buttonVariants, Card } from "@/components/ui";
import { cn } from "@/design-system";
import { safeGetPublicSiteConfig } from "@/shared/branding";

export interface AuthShellProps {
  title: string;
  description: string;
  badgeText?: string;
  children: ReactNode;
}

export async function AuthShell({ title, description, badgeText, children }: AuthShellProps) {
  const { settings, branding } = await safeGetPublicSiteConfig();

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[var(--hp-bg)] text-[var(--hp-text-primary)]">
      <header className="border-b border-[var(--hp-border)] bg-[var(--hp-surface)]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-13 max-w-5xl items-center justify-between px-4">
          <Link
            href="/"
            className="inline-flex items-center text-base font-bold tracking-tight text-[var(--hp-text-primary)] no-underline"
          >
            <SiteBrandMark
              branding={branding}
              siteName={settings.siteName}
              size={28}
              labelClassName="text-base"
            />
          </Link>

          <div className="flex items-center gap-2">
            <Link href="/" className={cn(buttonVariants({ variant: "ghost", size: "sm" }))}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>返回社区</span>
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[472px] flex-1 flex-col justify-center px-4 py-10">
        <Card variant="elevated" className="p-6 sm:p-8">
          <header className="mb-6 border-b border-[var(--hp-divider)] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--hp-text-primary)]">
                {title}
              </h1>
              {badgeText ? <Badge variant="accent">{badgeText}</Badge> : null}
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[var(--hp-text-secondary)]">
              {description}
            </p>
          </header>

          {children}
        </Card>
      </main>

      <footer className="border-t border-[var(--hp-border)] bg-[var(--hp-surface)] py-4 text-center text-xs text-[var(--hp-text-muted)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4">
          <Link href="/legal/terms-of-service" className="hover:text-[var(--hp-text-primary)] hover:underline">
            服务条款
          </Link>
          <Link href="/legal/privacy-policy" className="hover:text-[var(--hp-text-primary)] hover:underline">
            隐私政策
          </Link>
          <Link href="/legal/acceptable-use-policy" className="hover:text-[var(--hp-text-primary)] hover:underline">
            可接受使用政策
          </Link>
          <Link href="/help" className="hover:text-[var(--hp-text-primary)] hover:underline">
            帮助中心
          </Link>
          <span>{settings.copyright}</span>
        </div>
      </footer>
    </div>
  );
}
