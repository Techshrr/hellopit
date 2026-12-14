"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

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
      <div className="rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
        <p className="font-semibold">安全初始化说明（ADR-0014）：</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
          <li>全站当前处于受控初始化状态，邮箱域名白名单默认为空（EMPTY_ALLOWLIST → DENY）。</li>
          <li>
            {hasPendingSetupToken
              ? "检测到当前已存在有效的一次性初始化凭证（由运维终端签发），消费后将立即失效。"
              : "若您尚未获取一次性初始化凭证，请在部署服务器运行：node dist/init-setup-token.cjs（或 pnpm db:init-setup-token）。"}
          </li>
          <li>
            创建首位 Super Admin 后请立即进入「系统管理后台 → 中央邮箱域名白名单」添加允许注册和收发的邮箱域名。
          </li>
        </ul>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <div>
          <label
            htmlFor="setup-token"
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            一次性初始化凭证（Setup Token）
          </label>
          <input
            id="setup-token"
            type="password"
            required
            autoComplete="off"
            value={setupToken}
            onChange={(e) => setSetupToken(e.target.value)}
            placeholder="粘贴终端输出的 Setup Token"
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 font-mono text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>

        <div>
          <label
            htmlFor="setup-username"
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            首位超级管理员用户名（3–20 位 ASCII 字母/数字/下划线）
          </label>
          <input
            id="setup-username"
            type="text"
            required
            minLength={3}
            maxLength={20}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="例如：root_admin"
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>

        <div>
          <label
            htmlFor="setup-password"
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            超级管理员本地登录密码（至少 10 位）
          </label>
          <input
            id="setup-password"
            type="password"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>

        <div>
          <label
            htmlFor="setup-password-confirm"
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            确认管理员密码
          </label>
          <input
            id="setup-password-confirm"
            type="password"
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          {submitting ? "正在初始化..." : "完成首位 Super Admin 初始化并进入后台"}
        </button>
      </form>

      <div className="text-center text-xs text-neutral-500">
        已完成初始化？
        <Link href="/login" className="ml-1 underline hover:text-neutral-900 dark:hover:text-neutral-100">
          前往登录页
        </Link>
      </div>
    </div>
  );
}
