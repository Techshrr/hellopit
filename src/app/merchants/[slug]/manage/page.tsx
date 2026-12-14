import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getServerViewerAccess } from "@/app/_lib/viewer";
import { SiteShell } from "@/components/layout/SiteShell";
import { MerchantManageClient } from "@/components/merchant/MerchantManageClient";
import {
  getActiveMembership,
  getMerchantByPublicIdOrSlug,
  listMerchantMembers,
  MerchantError,
  type BusinessMerchantRole,
  type MerchantOperatingStatus,
  type MerchantType,
} from "@/modules/merchant";
import { listActiveNodes, listActiveTabs } from "@/modules/taxonomy";
import { zhCN } from "@/shared/copy/zh-CN";
import { getDb } from "@/shared/db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `商家主体管理 — ${zhCN.site.name}`,
};

export default async function MerchantManagePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ inviteToken?: string; transferToken?: string }>;
}) {
  const access = await getServerViewerAccess();
  if (access.state === "anonymous") redirect("/login");
  if (access.state === "unverified") redirect("/verify-email");

  const { slug } = await params;
  const { inviteToken, transferToken } = await searchParams;
  const db = getDb();
  const [tabs, nodes] = await Promise.all([listActiveTabs(db), listActiveNodes(db)]);

  let merchantRow;
  try {
    merchantRow = await getMerchantByPublicIdOrSlug(db, decodeURIComponent(slug));
  } catch (err) {
    if (err instanceof MerchantError && err.status === 404) notFound();
    throw err;
  }

  const membership = await getActiveMembership(db, merchantRow.id, access.auth.accountId);
  const members = membership
    ? await listMerchantMembers(db, merchantRow.publicId, access.auth.accountId)
    : [];

  return (
    <SiteShell tabs={tabs} nodes={nodes} viewer={access.auth.user}>
      <section className="space-y-4 rounded border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <header className="border-b border-neutral-100 pb-3 dark:border-neutral-800">
          <h1 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            商家管理：{merchantRow.displayName}（{merchantRow.slug}）
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            类型：{merchantRow.merchantType} · 经营态：{merchantRow.operatingStatus} · 我的角色：
            {membership?.role ?? "受邀待加入"}
          </p>
        </header>

        <MerchantManageClient
          merchant={{
            id: merchantRow.id,
            publicId: merchantRow.publicId,
            merchantType: merchantRow.merchantType as MerchantType,
            operatingStatus: merchantRow.operatingStatus as MerchantOperatingStatus,
            displayName: merchantRow.displayName,
            slug: merchantRow.slug,
            bio: merchantRow.bio,
            verificationCountryCode: merchantRow.verificationCountryCode,
            registrationCountryCode: merchantRow.registrationCountryCode,
            operatingCountryCode: merchantRow.operatingCountryCode,
            publicWebsiteUrl: merchantRow.publicWebsiteUrl,
            publicSupportUrl: merchantRow.publicSupportUrl,
            publicContactInfo: merchantRow.publicContactInfo,
            showPublicContactInfo: merchantRow.showPublicContactInfo,
            badgeScope: merchantRow.badgeScope,
            verifiedAt: merchantRow.verifiedAt ? merchantRow.verifiedAt.toISOString() : null,
            expiresAt: merchantRow.expiresAt ? merchantRow.expiresAt.toISOString() : null,
            createdAt: merchantRow.createdAt.toISOString(),
            viewerRole: (membership?.role as BusinessMerchantRole | undefined) ?? null,
          }}
          initialMembers={members}
          initialInviteToken={inviteToken ?? null}
          initialTransferToken={transferToken ?? null}
        />
      </section>
    </SiteShell>
  );
}
