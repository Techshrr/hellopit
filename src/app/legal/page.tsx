import Link from "next/link";
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { getServerLocale, getServerViewerAccess } from "@/app/_lib/viewer";
import { DocsShell } from "@/components/layout/DocsShell";
import {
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
import { zhCN } from "@/shared/copy/zh-CN";
import { formatDateTimeCn, formatLegalScope } from "@/shared/copy/labels";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `法律与规则中心 — ${zhCN.site.name}`,
  description: "查看 HelloPit 服务条款、隐私政策、商家规则、交易免责声明及社区治理与 Cookie 政策。",
};

const POLICY_GROUPS: Array<{
  title: string;
  description: string;
  slugs: string[];
}> = [
  {
    title: "基础协议与隐私保护",
    description: "涵盖账户使用条款、个人数据处理透明度与社区行为准则。",
    slugs: ["terms-of-service", "privacy-policy", "acceptable-use-policy"],
  },
  {
    title: "商家认证与交易协作规范",
    description: "明确商家主体核验、企业团队权限划分以及平台无资金托管的中立定位。",
    slugs: ["merchant-terms", "trade-disclaimer"],
  },
  {
    title: "知识产权、社区治理与说明",
    description: "说明版权投诉与反通知流程、违规举报处理机制及 Cookie 使用清单。",
    slugs: ["ip-copyright-policy", "content-reporting-policy", "cookie-policy"],
  },
];

export default async function LegalIndexPage() {
  const db = getDb();
  const [access, locale] = await Promise.all([getServerViewerAccess(), getServerLocale()]);

  const documents = await listPublicLegalDocuments(db, {
    locale,
    accountId: access.state === "verified" ? access.auth.accountId : null,
  });

  const docBySlug = new Map(documents.map((d) => [d.slug, d] as const));

  return (
    <DocsShell viewer={access.state === "verified" ? access.auth.user : null} section="legal">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--hp-divider)] pb-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[var(--hp-accent)]" aria-hidden="true" />
              <h1 className="text-xl font-semibold tracking-tight text-[var(--hp-text-primary)] sm:text-2xl">
                法律与规则中心
              </h1>
            </div>
            <p className="text-sm text-[var(--hp-text-muted)]">
              查阅 HelloPit 的服务条款、隐私处理方式、商家准则及社区治理规则。
            </p>
          </div>
          <Link
            href="/legal/privacy-requests"
            className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
          >
            隐私权利与数据导出
          </Link>
        </div>

        {POLICY_GROUPS.map((group) => (
          <Card key={group.title}>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">{group.title}</CardTitle>
              <CardDescription>{group.description}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
    </DocsShell>
  );
}
