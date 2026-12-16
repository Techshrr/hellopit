import Link from "next/link";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import {
  Alert,
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { cn } from "@/design-system";
import { listPublicLegalDocuments } from "@/modules/legal";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { formatDateTimeCn, formatLegalScope } from "@/shared/copy/labels";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `法律政策与规则中心 — ${zhCN.site.name}`,
  description: "查看 HelloPit 服务条款、隐私政策、商家规则、交易免责声明及社区治理与 Cookie 政策。",
};

const POLICY_GROUPS: Array<{
  title: string;
  description: string;
  slugs: string[];
}> = [
  {
    title: "核心协议与隐私保护",
    description: "涵盖账户使用基础条款、个人数据处理透明度与社区行为边界。",
    slugs: ["terms-of-service", "privacy-policy", "acceptable-use-policy"],
  },
  {
    title: "商家认证与交易协作规范",
    description: "明确商家主体核验、企业团队权限划分以及平台无资金托管的中立定位。",
    slugs: ["merchant-terms", "trade-disclaimer"],
  },
  {
    title: "知识产权、社区治理与技术说明",
    description: "说明版权侵权投诉与反通知机制、违规举报处理规则及 Cookie 使用清单。",
    slugs: ["ip-copyright-policy", "content-reporting-policy", "cookie-policy"],
  },
];

export default async function LegalIndexPage() {
  const db = getDb();
  const [tabs, nodes, access, locale] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getServerViewerAccess(),
    getServerLocale(),
  ]);

  const documents = await listPublicLegalDocuments(db, {
    locale,
    accountId: access.state === "verified" ? access.auth.accountId : null,
  });

  const docBySlug = new Map(documents.map((d) => [d.slug, d] as const));
  const hasDrafts = documents.some((d) => d.activeVersion?.version.endsWith("-draft"));

  return (
    <SiteShell
      tabs={tabs}
      nodes={nodes}
      viewer={access.state === "verified" ? access.auth.user : null}
      hideSidebar
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[var(--hp-accent)]" aria-hidden="true" />
                <CardTitle as="h1" className="text-xl font-semibold">
                  HelloPit 法律政策与规则中心
                </CardTitle>
              </div>
              <CardDescription className="text-xs sm:text-sm">
                全站 8 份独立规则文件均按版本号留档发布，透明披露平台边界、数据处理方式与用户权利路径。
              </CardDescription>
            </div>
            <Link
              href="/legal/privacy-requests"
              className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
            >
              隐私权利请求与数据导出
            </Link>
          </CardHeader>
          {hasDrafts ? (
            <CardContent className="pt-0">
              <Alert variant="info" className="text-xs leading-relaxed">
                当前展示的 <span className="font-mono">0.9.0-draft</span> 为结合 HelloPit 实际业务架构编制的完整中文草案，正式投入商业使用前需填妥待确认运营主体信息并经执业律师审定生效。
              </Alert>
            </CardContent>
          ) : null}
        </Card>

        {POLICY_GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{group.title}</CardTitle>
              <CardDescription>{group.description}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {group.slugs.map((slug) => {
                const doc = docBySlug.get(slug);
                if (!doc) return null;
                const version = doc.activeVersion?.version ?? "未发布";
                const isDraft = version.endsWith("-draft");
                return (
                  <Link
                    key={doc.slug}
                    href={`/legal/${doc.slug}`}
                    className="group flex flex-col justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/45 p-4 no-underline transition-colors hover:border-[var(--hp-accent)]/45 hover:bg-[var(--hp-surface-hover)]"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)] group-hover:text-[var(--hp-accent-fg)]">
                          {doc.defaultTitleZhCn}
                        </h2>
                        <div className="flex items-center gap-1.5">
                          {doc.activeVersion?.isMajorRevision ? (
                            <Badge variant="warning">重大修订</Badge>
                          ) : null}
                          <Badge variant={isDraft ? "neutral" : "success"}>
                            {isDraft ? `草案 v${version}` : `v${version}`}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--hp-text-secondary)]">
                        {doc.activeVersion?.summary ?? formatLegalScope(doc.requiredAtScope)}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[var(--hp-divider)] pt-2.5 text-xs text-[var(--hp-text-muted)]">
                      <span>{formatLegalScope(doc.requiredAtScope)}</span>
                      <span className="font-medium text-[var(--hp-accent-fg)]">
                        {doc.activeVersion ? formatDateTimeCn(doc.activeVersion.effectiveAt) : "查看全文"} →
                      </span>
                    </div>
                  </Link>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>
    </SiteShell>
  );
}
