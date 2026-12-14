import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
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
    redirect("/login");
  }
  if (access.state === "unverified") {
    redirect("/verify-email");
  }

  const db = getDb();
  const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);

  if (access.auth.user.role !== "admin") {
    return (
      <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
        <section className="rounded border border-red-200 bg-white p-5 text-xs text-red-700 dark:border-red-900 dark:bg-neutral-900 dark:text-red-300">
          403 无权访问系统更新中心（仅授权 Admin 管理员可操作）。
        </section>
      </SiteShell>
    );
  }

  const [overview, reauthenticated] = await Promise.all([
    getUpdateOverview(getUpdaterDeps().db),
    isSessionReauthenticated(getIdentityDeps(), access.auth.sessionPublicId),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <div>
            <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              HelloPit 在线更新与维护中心（Update Center）
            </h1>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              Ed25519 签名清单验签 · SHA-256 制品校验 · 自动备份与 Expand-Contract 迁移 · 进程隔离原子切换与失败自动回滚。
            </p>
          </div>
          <Link
            href="/admin"
            className="rounded border border-neutral-300 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            ← 返回管理后台总览
          </Link>
        </header>

        <AdminUpdatesClient
          initialOverview={overview}
          initialReauthenticated={reauthenticated}
        />
      </section>
    </SiteShell>
  );
}
