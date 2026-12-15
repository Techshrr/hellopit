import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { getIdentityDeps, getSystemInitializationStatus } from "@/modules/identity";
import { zhCN } from "@/shared/copy/zh-CN";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: `${zhCN.auth.loginTitle} — ${zhCN.site.name}`,
  description: zhCN.auth.loginDesc,
};

export default async function LoginPage() {
  const deps = getIdentityDeps();
  const initStatus = await getSystemInitializationStatus(deps.db, deps.clock);

  return (
    <AuthShell title={zhCN.auth.loginTitle} description={zhCN.auth.loginDesc}>
      <LoginForm systemInitialized={initStatus.initialized} />
    </AuthShell>
  );
}
