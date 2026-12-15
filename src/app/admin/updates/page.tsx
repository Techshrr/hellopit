import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminUpdatesClient } from "@/components/admin/AdminUpdatesClient";
import { SiteShell } from "@/components/layout/SiteShell";
import { getIdentityDeps, isSessionReauthenticated } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { getUpdateOverview, getUpdaterDeps } from "@/modules/updater";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `系统更新中心 — ${zhCN.site.name}`,
};

export default async function AdminUpdatesPage() {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") {
    redirect("/admin/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  if (access.auth.user.role !== "admin") {
    const db = getDb();
    const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <section className="rounded-lg border border-red-200 bg-[var(--hp-surface)] p-5 text-xs text-red-700 dark:border-red-900 dark:text-red-300">
          403 无权访问系统更新中心（仅授权管理员可操作）。
        </section>
      </SiteShell>
    );
  }

  const [overview, reauthenticated] = await Promise.all([
    getUpdateOverview(getUpdaterDeps().db),
    isSessionReauthenticated(getIdentityDeps(), access.auth.sessionPublicId),
  ]);

  return (
    <AdminShell viewer={access.auth.user} activePath="/admin/updates">
      <section className="space-y-4 rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-5">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--hp-border-soft)] pb-3">
          <div>
            <h1 className="text-base font-semibold text-[var(--hp-text)]">
              HelloPit 在线更新与维护中心
            </h1>
            <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
              Ed25519 签名清单验签 · SHA-256 制品校验 · 自动备份与两阶段迁移 · 进程隔离原子切换与失败自动回滚。
            </p>
          </div>
          <Link
            href="/admin"
            className="hp-btn hp-btn-secondary hp-btn-sm"
          >
            ← 返回管理后台总览
          </Link>
        </header>

        <AdminUpdatesClient
          initialOverview={overview}
          initialReauthenticated={reauthenticated}
        />
      </section>
    </AdminShell>
  );
}
