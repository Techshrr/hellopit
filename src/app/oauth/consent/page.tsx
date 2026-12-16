import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AuthShell } from "@/components/auth/AuthShell";
import { OAuthConsentForm } from "@/components/auth/OAuthConsentForm";
import { OAUTH_PENDING_COOKIE_NAME } from "@/app/api/v1/auth/_lib";
import { getIdentityDeps, getPendingOAuthSignup } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `第三方注册协议确认 — ${zhCN.site.name}`,
  description: "首次通过第三方账号登录创建 HelloPit 账户前，请先阅读并确认法律与隐私政策",
};

export default async function OAuthConsentPage() {
  const cookieStore = await cookies();
  const pendingToken = cookieStore.get(OAUTH_PENDING_COOKIE_NAME)?.value ?? "";
  const preview = pendingToken
    ? await getPendingOAuthSignup(getIdentityDeps(), pendingToken)
    : null;

  const providerTitle = preview?.provider === "google" ? "Google" : "GitHub";

  return (
    <AuthShell
      title="第三方账户注册确认"
      description={`仅首次通过 ${providerTitle} 授权创建 HelloPit 账户时须确认以下服务条款与隐私政策，后续登录无需重复确认。`}
    >
      <OAuthConsentForm preview={preview} />
    </AuthShell>
  );
}
