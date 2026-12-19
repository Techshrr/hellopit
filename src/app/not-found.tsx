import Link from "next/link";
import { Compass, Search } from "lucide-react";
import { buttonVariants, Card, HelloPitLogoMark } from "@/components/ui";
import { cn } from "@/design-system";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--hp-bg)] px-4 py-12 text-[var(--hp-text-primary)]">
      <Card className="w-full max-w-md p-6 text-center space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]">
          <HelloPitLogoMark size={24} />
        </div>
        <div className="space-y-1.5">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--hp-text-muted)]">
            404 · 页面不存在
          </p>
          <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
            未找到您访问的页面或内容
          </h1>
          <p className="text-xs leading-relaxed text-[var(--hp-text-muted)]">
            该页面或帖子可能已被作者撤回、管理员隐藏，或者访问地址已变更。
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Link href="/" className={cn(buttonVariants({ variant: "primary", size: "sm" }))}>
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回社区首页</span>
          </Link>
          <Link href="/search" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>搜索全站内容</span>
          </Link>
        </div>
      </Card>
    </div>
  );
}
