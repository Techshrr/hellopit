import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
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
      <section className="rounded-lg border border-[var(--hp-border)] bg-[var(--hp-surface)] p-5">
        {resolution.kind === "deleted" ? (
          <div className="space-y-2">
            <h1 className="text-base font-semibold text-[var(--hp-text)]">
              {resolution.profile.displayName}
            </h1>
            <p className="text-xs text-[var(--hp-text-muted)]">
              该账号已完成注销并匿名化身份，公开资料不可查看，原用户名仍永久保留以防范冒用。
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--hp-border-soft)] pb-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--hp-surface-muted)] text-xs font-semibold text-[var(--hp-text)]">
                  {resolution.profile.username.slice(0, 1).toUpperCase()}
                </span>
                <h1 className="text-lg font-semibold text-[var(--hp-text)]">
                  {resolution.profile.username}
                </h1>
                <span className="rounded bg-[var(--hp-surface-muted)] px-1.5 py-0.5 text-xs font-medium text-[var(--hp-text-muted)]">
                  TL{resolution.profile.trustLevel}
                </span>
              </div>
              <Link
                href="/"
                className="hp-btn hp-btn-secondary hp-btn-sm"
              >
                {zhCN.taxonomy.backHome}
              </Link>
            </header>

            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-[var(--hp-text-muted)]">公开 ID</dt>
                <dd className="mt-0.5 font-mono text-[var(--hp-text)]">
                  {resolution.profile.publicId}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--hp-text-muted)]">加入时间</dt>
                <dd className="mt-0.5 text-[var(--hp-text)]">
                  {resolution.profile.createdAt.slice(0, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--hp-text-muted)]">账户状态</dt>
                <dd className="mt-0.5 text-[var(--hp-text)]">
                  {resolution.profile.status === "active" ? (
                    "正常"
                  ) : resolution.profile.status === "banned" ? (
                    <span className="inline-block rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                      已永久封禁
                    </span>
                  ) : (
                    resolution.profile.status
                  )}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </section>
    </SiteShell>
  );
}
