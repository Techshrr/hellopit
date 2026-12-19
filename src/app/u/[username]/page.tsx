import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { Calendar, Edit3, LayoutDashboard } from "lucide-react";
import { getVerifiedPublicViewer } from "@/app/_lib/viewer";
import { TrustLevelBadge, UserRoleBadge } from "@/components/business";
import { ProfileShell } from "@/components/layout/ProfileShell";
import { PublicProfileTabs, type PublicProfileTabKey } from "@/components/profile/PublicProfileTabs";
import { SkeletonTopicList } from "@/components/skeleton";
import { Avatar, Badge, buttonVariants, Card, CardContent } from "@/components/ui";
import { cn } from "@/design-system";
import { listPublicRepliesByAuthor, listTopics } from "@/modules/discussion";
import { resolvePublicProfileByUsername } from "@/modules/identity";
import { listPublicVerifiedMerchantsByAccountId } from "@/modules/merchant";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";
import { getEnv } from "@/shared/env";

export const dynamic = "force-dynamic";

interface UserProfilePageProps {
  params: Promise<{ username: string }>;
  searchParams?: Promise<{ tab?: string | string[] }>;
}

function normalizeJoinDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月加入`;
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
    title: `${res.profile.username} 的个人主页 — ${zhCN.site.name}`,
    description: res.profile.bio || `${res.profile.username} 在 HelloPit 的公开社区主页`,
    alternates: {
      canonical: new URL(
        `/u/${encodeURIComponent(res.profile.username)}`,
        getEnv().APP_URL
      ).toString(),
    },
  };
}

export default async function UserProfilePage({ params, searchParams }: UserProfilePageProps) {
  const [{ username }, query] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({} as { tab?: string | string[] }),
  ]);
  const decoded = decodeURIComponent(username);
  const db = getDb();

  const [viewer, resolution] = await Promise.all([
    getVerifiedPublicViewer(),
    resolvePublicProfileByUsername(db, decoded),
  ]);

  if (resolution.kind === "not_found") {
    notFound();
  }

  if (resolution.kind === "alias_redirect") {
    permanentRedirect(`/u/${encodeURIComponent(resolution.canonicalUsername)}`);
  }

  if (resolution.kind === "deleted") {
    return (
      <ProfileShell viewer={viewer}>
        <Card>
          <CardContent className="space-y-2 p-6">
            <h1 className="text-lg font-semibold text-[var(--hp-text-primary)]">
              {resolution.profile.displayName}
            </h1>
            <p className="text-sm text-[var(--hp-text-muted)]">
              该账号已完成注销并匿名化身份，公开资料不可查看，原用户名仍保留以防冒用。
            </p>
          </CardContent>
        </Card>
      </ProfileShell>
    );
  }

  const rawTab = Array.isArray(query.tab) ? query.tab[0] : query.tab;
  const initialTab: PublicProfileTabKey =
    rawTab === "replies" || rawTab === "merchants" ? rawTab : "topics";

  const isOwnProfile = Boolean(viewer && viewer.publicId === resolution.profile.publicId);

  return (
    <ProfileShell viewer={viewer}>
      <div className="space-y-6">
        {/* 通栏公开个人名片头（严格零泄露邮箱/内部ID/设备信息/账户状态） */}
        <Card>
          <CardContent className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-4">
                <Avatar
                  name={resolution.profile.username}
                  src={resolution.profile.avatarUrl}
                  size="lg"
                />
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-semibold tracking-tight text-[var(--hp-text-primary)]">
                      {resolution.profile.username}
                    </h1>
                    <UserRoleBadge role={resolution.profile.role} />
                    <TrustLevelBadge trustLevel={resolution.profile.trustLevel} />
                    {resolution.profile.status === "banned" ? (
                      <Badge variant="error">已永久封禁</Badge>
                    ) : null}
                  </div>

                  {resolution.profile.bio ? (
                    <p className="max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-[var(--hp-text-secondary)]">
                      {resolution.profile.bio}
                    </p>
                  ) : (
                    <p className="text-xs text-[var(--hp-text-muted)]">
                      {isOwnProfile ? "暂未填写个人简介，可在账号设置中补充介绍。" : "这位社区成员很低调，暂未填写个人简介。"}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-[var(--hp-text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{normalizeJoinDate(resolution.profile.createdAt)}</span>
                    </span>
                  </div>
                </div>
              </div>

              {isOwnProfile ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/settings/profile"
                    className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>编辑资料</span>
                  </Link>
                  <Link
                    href="/center"
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>个人中心</span>
                  </Link>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* 社区公开活动内容区（守卫与 308/404 判断完成后流式加载） */}
        <Suspense fallback={<SkeletonTopicList count={4} />}>
          <UserPublicActivitySection
            accountId={resolution.accountId}
            username={resolution.profile.username}
            isOwnProfile={isOwnProfile}
            initialTab={initialTab}
          />
        </Suspense>
      </div>
    </ProfileShell>
  );
}

async function UserPublicActivitySection({
  accountId,
  username,
  isOwnProfile,
  initialTab,
}: {
  accountId: number;
  username: string;
  isOwnProfile: boolean;
  initialTab: PublicProfileTabKey;
}) {
  const db = getDb();
  const [topicsResult, publicReplies, verifiedMerchants] = await Promise.all([
    listTopics(db, {
      sort: "latest",
      authorAccountId: accountId,
      page: 1,
      pageSize: 30,
    }),
    listPublicRepliesByAuthor(db, accountId, 25),
    listPublicVerifiedMerchantsByAccountId(db, accountId),
  ]);

  return (
    <PublicProfileTabs
      username={username}
      isOwnProfile={isOwnProfile}
      initialTab={initialTab}
      topics={topicsResult.items}
      replies={publicReplies}
      merchants={verifiedMerchants}
    />
  );
}
