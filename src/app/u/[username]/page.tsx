import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { TrustLevelBadge } from "@/components/business";
import { SiteShell } from "@/components/layout/SiteShell";
import { Avatar, Badge, buttonVariants, Card, CardContent, CardHeader } from "@/components/ui";
import { cn } from "@/design-system";
import { resolvePublicProfileByUsername } from "@/modules/identity";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface UserProfilePageProps {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({
  params,
}: UserProfilePageProps): Promise<Metadata> {
  const { username } = await params;
  const decoded = decodeURIComponent(username);
  const res = await resolvePublicProfileByUsername(getDb(), decoded);

  if (res.kind === "not_found") {
    return { title: `${zhCN.errors.notFound} — ${zhCN.site.name}` };
  }
  if (res.kind === "alias_redirect") {
    return {
      title: `${res.canonicalUsername} — ${zhCN.site.name}`,
      alternates: {
        canonical: new URL(
          `/u/${encodeURIComponent(res.canonicalUsername)}`,
          getEnv().APP_URL
        ).toString(),
      },
    };
  }
  if (res.kind === "deleted") {
    return {
      title: `${res.profile.displayName} — ${zhCN.site.name}`,
      robots: { index: false, follow: false },
    };
  }

  return {
    title: `${res.profile.username} — ${zhCN.site.name}`,
    alternates: {
      canonical: new URL(
        `/u/${encodeURIComponent(res.profile.username)}`,
        getEnv().APP_URL
      ).toString(),
    },
  };
}

export default async function UserProfilePage({ params }: UserProfilePageProps) {
  const { username } = await params;
  const decoded = decodeURIComponent(username);
  const db = getDb();

  const [tabs, nodes, viewer, resolution] = await Promise.all([
    listActiveTabs(db),
    listActiveNodes(db),
    getVerifiedPublicViewer(),
    resolvePublicProfileByUsername(db, decoded),
  ]);

  if (resolution.kind === "not_found") {
    notFound();
  }

  if (resolution.kind === "alias_redirect") {
    permanentRedirect(`/u/${encodeURIComponent(resolution.canonicalUsername)}`);
  }

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={viewer}>
      <Card>
        {resolution.kind === "deleted" ? (
          <CardContent className="space-y-2 p-5">
            <h1 className="text-base font-semibold text-[var(--hp-text-primary)]">
              {resolution.profile.displayName}
            </h1>
            <p className="text-xs text-[var(--hp-text-muted)]">
              该账号已完成注销并匿名化身份，公开资料不可查看，原用户名仍永久保留以防范冒用。
            </p>
          </CardContent>
        ) : (
          <>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar name={resolution.profile.username} size="md" />
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
                    {resolution.profile.username}
                  </h1>
                  <TrustLevelBadge trustLevel={resolution.profile.trustLevel} />
                </div>
              </div>
              <Link href="/" className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}>
                {zhCN.taxonomy.backHome}
              </Link>
            </CardHeader>

            <CardContent>
              <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                <div>
                  <dt className="text-[var(--hp-text-muted)]">公开 ID</dt>
                  <dd className="mt-1 font-mono text-[var(--hp-text-primary)]">
                    {resolution.profile.publicId}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--hp-text-muted)]">加入时间</dt>
                  <dd className="mt-1 text-[var(--hp-text-primary)] tabular-nums">
                    {resolution.profile.createdAt.slice(0, 10)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--hp-text-muted)]">账户状态</dt>
                  <dd className="mt-1 text-[var(--hp-text-primary)]">
                    {resolution.profile.status === "active" ? (
                      <Badge variant="success">正常</Badge>
                    ) : resolution.profile.status === "banned" ? (
                      <Badge variant="danger">已永久封禁</Badge>
                    ) : (
                      resolution.profile.status
                    )}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </>
        )}
      </Card>
    </SiteShell>
  );
}
