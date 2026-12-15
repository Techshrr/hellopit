"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { zhCN } from "@/shared/copy/zh-CN";

export interface RegisterFormProps {
  turnstileMode: "fake" | "cloudflare";
  turnstileSiteKey?: string;
  registrationMode?: "open" | "invite_only";
}

export function RegisterForm({
  turnstileMode,
  turnstileSiteKey,
  registrationMode = "open",
}: RegisterFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [emailVerificationCode, setEmailVerificationCode] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [turnstileToken, setTurnstileToken] = useState(
    turnstileMode === "fake" ? "local-dev-pass" : ""
  );
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [acceptPrivacy, setAcceptPrivacy] = useState(false);

  const [codeCountdown, setCodeCountdown] = useState(0);
  const [sendingCode, setSendingCode] = useState(false);
  const [codeNotice, setCodeNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (codeCountdown <= 0) return;
    const timer = setInterval(() => {
      setCodeCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [codeCountdown]);

  async function handleSendCode() {
    setError(null);
    setCodeNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setError("请先输入有效的邮箱地址");
      return;
    }

    setSendingCode(true);
    try {
      const response = await fetch("/api/v1/auth/register/send-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        cooldownSeconds?: number;
        expiresInMinutes?: number;
        error?: { message?: string };
      };
      if (!response.ok) {
        setError(payload.error?.message ?? "验证码发送失败，请检查邮箱域名是否被允许");
        return;
      }
      setCodeCountdown(payload.cooldownSeconds ?? 60);
      setCodeNotice(`验证码已发送至邮箱，${payload.expiresInMinutes ?? 10} 分钟内有效。`);
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSendingCode(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError("两次输入的密码不一致，请核对后重试");
      return;
    }

    if (!acceptTerms || !acceptPrivacy) {
      setError("请先阅读并勾选同意《服务条款》与《隐私政策》");
      return;
    }

    if (!emailVerificationCode.trim()) {
      setError("请输入邮箱收到的 6 位验证码");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          emailVerificationCode: emailVerificationCode.trim(),
          username: username.trim(),
          password,
          turnstileToken,
          requireLegalConsent: true,
          acceptTermsOfService: acceptTerms,
          acceptPrivacyPolicy: acceptPrivacy,
          ...(inviteCode.trim() ? { inviteCode: inviteCode.trim() } : {}),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        user?: { emailVerified?: boolean };
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "注册失败，请检查填写信息");
        return;
      }

      if (payload.user?.emailVerified) {
        router.push("/");
      } else {
        router.push("/verify-email");
      }
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      {codeNotice ? (
        <div
          role="status"
          className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          {codeNotice}
        </div>
      ) : null}

      <div>
        <label
          htmlFor="reg-email"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          {zhCN.auth.emailLabel}
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="reg-email"
            name="email"
            type="email"
            required
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="hp-input h-10 flex-1 px-3"
          />
          <button
            type="button"
            disabled={sendingCode || codeCountdown > 0}
            onClick={() => void handleSendCode()}
            className="hp-btn hp-btn-secondary h-10 shrink-0 px-3 text-xs"
          >
            {sendingCode
              ? "发送中..."
              : codeCountdown > 0
                ? `${codeCountdown} 秒后重发`
                : "发送验证码"}
          </button>
        </div>
      </div>

      <div>
        <label
          htmlFor="reg-email-code"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          邮箱验证码（6 位数字）
        </label>
        <input
          id="reg-email-code"
          name="emailVerificationCode"
          type="text"
          inputMode="numeric"
          required
          maxLength={8}
          placeholder="请输入邮箱收到的 6 位验证码"
          value={emailVerificationCode}
          onChange={(e) => setEmailVerificationCode(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3 font-mono tracking-widest"
        />
      </div>

      <div>
        <label
          htmlFor="reg-username"
          className="block text-xs font-medium text-[var(--hp-text-secondary)]"
        >
          {zhCN.auth.usernameLabel}
        </label>
        <input
          id="reg-username"
          name="username"
          type="text"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]{3,20}"
          autoComplete="username"
          placeholder="支持 3–20 位字母、数字与下划线"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="hp-input mt-1.5 h-10 px-3"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="reg-password"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            {zhCN.auth.passwordLabel}
          </label>
          <input
            id="reg-password"
            name="password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="至少 8 位字符"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="hp-input mt-1.5 h-10 px-3"
          />
        </div>

        <div>
          <label
            htmlFor="reg-password-confirm"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            确认密码
          </label>
          <input
            id="reg-password-confirm"
            name="confirmPassword"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="请再次输入密码"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="hp-input mt-1.5 h-10 px-3"
          />
        </div>
      </div>

      {registrationMode === "invite_only" ? (
        <div>
          <label
            htmlFor="reg-invite-code"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            一次性邀请码（当前仅开放受邀注册）
          </label>
          <input
            id="reg-invite-code"
            name="inviteCode"
            type="text"
            required
            maxLength={64}
            placeholder="例如 HP-XXXXXXXX"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            className="hp-input mt-1.5 h-10 px-3 font-mono"
          />
        </div>
      ) : null}

      {turnstileMode === "cloudflare" ? (
        <div>
          <label
            htmlFor="reg-turnstile"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            人机安全校验
          </label>
          {turnstileSiteKey ? (
            <div className="cf-turnstile mt-1.5" data-sitekey={turnstileSiteKey} />
          ) : null}
          <input
            id="reg-turnstile"
            name="turnstileToken"
            type="text"
            required
            placeholder="请完成人机验证"
            value={turnstileToken}
            onChange={(e) => setTurnstileToken(e.target.value)}
            className="hp-input mt-1.5 h-9 px-3 text-xs"
          />
        </div>
      ) : null}

      <div className="space-y-2 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface-subtle)] p-3 text-xs text-[var(--hp-text-secondary)]">
        <label className="flex cursor-pointer items-start gap-2">
          <input
            id="reg-accept-terms"
            type="checkbox"
            checked={acceptTerms}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[var(--hp-border-strong)]"
          />
          <span>
            我已阅读并同意
            <Link
              href="/legal/terms-of-service"
              target="_blank"
              rel="noopener noreferrer"
              className="mx-1 font-medium text-[var(--hp-accent)] underline"
            >
              《HelloPit 服务条款》
            </Link>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-2">
          <input
            id="reg-accept-privacy"
            type="checkbox"
            checked={acceptPrivacy}
            onChange={(e) => setAcceptPrivacy(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[var(--hp-border-strong)]"
          />
          <span>
            我已阅读并同意
            <Link
              href="/legal/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="mx-1 font-medium text-[var(--hp-accent)] underline"
            >
              《HelloPit 隐私政策》
            </Link>
          </span>
        </label>
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="hp-btn hp-btn-primary h-10 w-full text-sm"
      >
        {submitting ? "正在提交注册..." : zhCN.auth.submitRegister}
      </button>

      <div className="text-right text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="text-[var(--hp-accent)] hover:underline">
          {zhCN.auth.goToLogin}
        </Link>
      </div>
    </form>
  );
}
