import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { ShowcaseClient } from "@/components/design-system/ShowcaseClient";
import { SiteShell } from "@/components/layout/SiteShell";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `Design System 2.0 组件规范展示台 — ${zhCN.site.name}`,
  description: "HelloPit 标准化 UI 原语、业务组合组件与双主题 Design Tokens 内部交互验收台。",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function DesignSystemPage() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ENABLE_DESIGN_SYSTEM_SHOWCASE !== "true"
  ) {
    notFound();
  }

  const db = getDb();
  const [tabs, nodes, viewer] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
  ]);

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <ShowcaseClient />
    </SiteShell>
  );
}
