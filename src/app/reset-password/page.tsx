import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.resetTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.resetRequestDesc,
};

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawToken = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = rawToken?.trim() || undefined;

  return (
    <AuthShell
      title={zhCN.auth.resetTitle}
      description={token ? zhCN.auth.resetConfirmDesc : zhCN.auth.resetRequestDesc}
    >
      <ResetPasswordForm initialToken={token} />
    </AuthShell>
  );
}
