"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button, buttonVariants, Card } from "@/components/ui";
import { cn } from "@/design-system";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error boundary caught:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--hp-bg)] px-4 py-12 text-[var(--hp-text-primary)]">
      <Card className="w-full max-w-md p-6 text-center space-y-4">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[var(--hp-error-border)] bg-[var(--hp-error-bg)] text-[var(--hp-error-fg)]">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-[var(--hp-error-fg)]">
            服务暂时异常
          </p>
          <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
            页面渲染遇到意外中断
          </h1>
          <p className="text-xs leading-relaxed text-[var(--hp-text-muted)]">
            请尝试重新加载当前视图；若问题持续，请联系站点管理员并附带以下参考编号。
          </p>
          {error.digest ? (
            <p className="font-mono text-[11px] text-[var(--hp-text-subtle)]">
              参考编号：{error.digest}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <Button type="button" variant="primary" size="sm" onClick={() => reset()}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>重试加载</span>
          </Button>
          <Link href="/" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
            返回首页
          </Link>
        </div>
      </Card>
    </div>
  );
}
