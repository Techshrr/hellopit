"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function AdminLoginForm({ systemInitialized = true }: { systemInitialized?: boolean }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        user?: { role?: string };
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "管理员认证失败，请核对凭据");
        return;
      }

      if (payload.user?.role !== "admin") {
        await fetch("/api/v1/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }).catch(() => undefined);
        setError("当前账号不具备超级管理员权限，请返回社区普通登录入口。");
        return;
      }

      router.push("/admin");
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!systemInitialized ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
          尚未创建首位超级管理员，请先访问
          <Link href="/setup" className="ml-1 font-semibold underline">
            系统初始化向导
          </Link>
          。
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div>
        <label
          htmlFor="admin-login-identifier"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          管理员用户名或邮箱
        </label>
        <input
          id="admin-login-identifier"
          name="identifier"
          type="text"
          required
          autoComplete="username"
          placeholder="请输入管理员用户名或绑定的邮箱"
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3"
        />
      </div>

      <div>
        <label
          htmlFor="admin-login-password"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          管理员密码
        </label>
        <input
          id="admin-login-password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          placeholder="请输入管理员登录密码"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3"
        />
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="hp-btn hp-btn-primary h-10 w-full text-sm"
      >
        {submitting ? "验证中..." : "登录管理后台"}
      </button>

      <div className="flex items-center justify-between pt-1 text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="hover:text-[var(--hp-text)] hover:underline">
          前往普通用户登录
        </Link>
        <Link href="/reset-password" className="hover:text-[var(--hp-text)] hover:underline">
          忘记密码
        </Link>
      </div>
    </form>
  );
}
