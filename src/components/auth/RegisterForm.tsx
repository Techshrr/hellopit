"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Checkbox, FormField, Input, toast } from "@/components/ui";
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
      const msg = `验证码已发送至邮箱，${payload.expiresInMinutes ?? 10} 分钟内有效。`;
      setCodeNotice(msg);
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

      toast.success("账号创建成功");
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
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {codeNotice ? (
        <Alert variant="success" className="text-xs">
          {codeNotice}
        </Alert>
      ) : null}

      <FormField label={zhCN.auth.emailLabel} htmlFor="reg-email" required>
        <div className="flex gap-2">
          <Input
            id="reg-email"
            name="email"
            type="email"
            size="lg"
            required
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="flex-1"
          />
          <Button
            type="button"
            variant="secondary"
            size="lg"
            loading={sendingCode}
            disabled={codeCountdown > 0}
            onClick={() => void handleSendCode()}
            className="shrink-0 text-xs tabular-nums"
          >
            {sendingCode
              ? "发送中..."
              : codeCountdown > 0
                ? `${codeCountdown} 秒后重发`
                : "发送验证码"}
          </Button>
        </div>
      </FormField>

      <FormField label="邮箱验证码（6 位数字）" htmlFor="reg-email-code" required>
        <Input
          id="reg-email-code"
          name="emailVerificationCode"
          type="text"
          size="lg"
          inputMode="numeric"
          required
          maxLength={8}
          placeholder="请输入邮箱收到的 6 位验证码"
          value={emailVerificationCode}
          onChange={(e) => setEmailVerificationCode(e.target.value)}
          className="font-mono tracking-widest"
        />
      </FormField>

      <FormField label={zhCN.auth.usernameLabel} htmlFor="reg-username" required>
        <Input
          id="reg-username"
          name="username"
          type="text"
          size="lg"
          required
          minLength={3}
          maxLength={20}
          pattern="[A-Za-z0-9_]{3,20}"
          autoComplete="username"
          placeholder="支持 3–20 位字母、数字与下划线"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label={zhCN.auth.passwordLabel} htmlFor="reg-password" required>
          <Input
            id="reg-password"
            name="password"
            type="password"
            size="lg"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="至少 8 位字符"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>

        <FormField label="确认密码" htmlFor="reg-password-confirm" required>
          <Input
            id="reg-password-confirm"
            name="confirmPassword"
            type="password"
            size="lg"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            placeholder="请再次输入密码"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </FormField>
      </div>

      {registrationMode === "invite_only" ? (
        <FormField label="一次性邀请码（当前仅开放受邀注册）" htmlFor="reg-invite-code" required>
          <Input
            id="reg-invite-code"
            name="inviteCode"
            type="text"
            size="lg"
            required
            maxLength={64}
            placeholder="例如 HP-XXXXXXXX"
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            className="font-mono"
          />
        </FormField>
      ) : null}

      {turnstileMode === "cloudflare" ? (
        <FormField label="人机安全校验" htmlFor="reg-turnstile" required>
          {turnstileSiteKey ? (
            <div className="cf-turnstile mb-1.5" data-sitekey={turnstileSiteKey} />
          ) : null}
          <Input
            id="reg-turnstile"
            name="turnstileToken"
            type="text"
            size="md"
            required
            placeholder="请完成人机验证"
            value={turnstileToken}
            onChange={(e) => setTurnstileToken(e.target.value)}
          />
        </FormField>
      ) : null}

      <div className="space-y-2.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-3 text-xs text-[var(--hp-text-secondary)]">
        <label htmlFor="reg-accept-terms" className="flex cursor-pointer items-center gap-2">
          <Checkbox
            id="reg-accept-terms"
            checked={acceptTerms}
            onCheckedChange={(checked) => setAcceptTerms(checked === true)}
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

        <label htmlFor="reg-accept-privacy" className="flex cursor-pointer items-center gap-2">
          <Checkbox
            id="reg-accept-privacy"
            checked={acceptPrivacy}
            onCheckedChange={(checked) => setAcceptPrivacy(checked === true)}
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

      <Button type="submit" size="lg" loading={submitting} className="w-full">
        {submitting ? "正在提交注册..." : zhCN.auth.submitRegister}
      </Button>

      <div className="text-right text-xs text-[var(--hp-text-muted)]">
        <Link href="/login" className="text-[var(--hp-accent)] hover:underline">
          {zhCN.auth.goToLogin}
        </Link>
      </div>
    </form>
  );
}
