"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, FormField, Input, PasswordInput, toast } from "@/components/ui";

interface SetupWizardClientProps {
  hasPendingSetupToken: boolean;
}

export function SetupWizardClient({ hasPendingSetupToken }: SetupWizardClientProps) {
  const router = useRouter();
  const [setupToken, setSetupToken] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("两次输入的密码不一致，请确认");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/setup/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          setupToken,
          username,
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setError(data.error?.message ?? "系统初始化失败，请检查一次性凭证与输入格式");
        return;
      }
      toast.success("超级管理员初始化完成");
      router.push("/admin#admin-email-allowlist");
      router.refresh();
    } catch {
      setError("网络请求异常，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Alert variant="warning" title="安全初始化说明（ADR-0014）" className="text-xs">
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
          <li>全站当前处于受控初始化状态，邮箱域名白名单默认为空（未配置允许域名时拒绝注册与登录）。</li>
          <li>
            {hasPendingSetupToken
              ? "检测到当前已存在有效的一次性初始化凭证（由运维终端签发），消费后将立即失效。"
              : "若您尚未获取一次性初始化凭证，请在部署服务器运行：node dist/init-setup-token.cjs（或 pnpm db:init-setup-token）。"}
          </li>
          <li>
            创建首位超级管理员后请立即进入「系统管理后台 → 中央邮箱域名白名单」添加允许注册和收发的邮箱域名。
          </li>
        </ul>
      </Alert>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error ? (
          <Alert variant="error" className="text-xs">
            {error}
          </Alert>
        ) : null}

        <FormField label="一次性初始化凭证" htmlFor="setup-token" required>
          <PasswordInput
            id="setup-token"
            size="lg"
            required
            autoComplete="off"
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
            placeholder="粘贴终端输出的一次性初始化凭证"
            className="font-mono text-xs"
          />
        </FormField>

        <FormField
          label="首位管理员用户名"
          htmlFor="setup-username"
          description="支持 3–20 位字母、数字或下划线"
          required
        >
          <Input
            id="setup-username"
            type="text"
            size="lg"
            required
            minLength={3}
            maxLength={20}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="如 root_admin"
          />
        </FormField>

        <FormField label="管理员登录密码" htmlFor="setup-password" description="长度至少 10 位" required>
          <PasswordInput
            id="setup-password"
            size="lg"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            placeholder="至少 10 位字符"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>

        <FormField label="确认管理员密码" htmlFor="setup-password-confirm" required>
          <PasswordInput
            id="setup-password-confirm"
            size="lg"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            placeholder="再次输入密码"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </FormField>

        <Button type="submit" size="lg" loading={submitting} className="w-full">
          {submitting ? "正在初始化..." : "完成首位超级管理员初始化并进入后台"}
        </Button>
      </form>

      <div className="text-center text-xs text-[var(--hp-text-muted)]">
        已完成初始化？
        <Link href="/login" className="ml-1 text-[var(--hp-accent)] underline">
          前往登录页
        </Link>
      </div>
    </div>
  );
}
