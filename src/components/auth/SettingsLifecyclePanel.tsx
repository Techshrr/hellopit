"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, ConfirmDialog, Input, toast } from "@/components/ui";

export function SettingsLifecyclePanel({
  currentUsername,
  cooldownDays,
}: {
  currentUsername: string;
  cooldownDays: number;
}) {
  const router = useRouter();
  const [newEmail, setNewEmail] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  async function handleEmailChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/email-change/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "换绑申请失败");
        return;
      }
      setNewEmail("");
      const msg = data.message ?? "验证邮件已发送至新邮箱";
      setNotice(msg);
      toast.success(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleUsernameChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/v1/auth/username", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newUsername }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        username?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "修改用户名失败");
        return;
      }
      setNewUsername("");
      const msg = `用户名已变更为 ${data.username}，旧主页链接将自动重定向。`;
      setNotice(msg);
      toast.success(msg);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  function handleDeleteRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmDeleteText.trim() !== currentUsername) {
      setError(`请输入当前用户名 "${currentUsername}" 以确认注销`);
      return;
    }
    setError(null);
    setDeleteDialogOpen(true);
  }

  async function handleConfirmDeleteAccount() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        const msg = data.error?.message ?? "账号注销失败，请先完成身份重验证";
        setError(msg);
        toast.error(msg);
        setDeleteDialogOpen(false);
        return;
      }
      setDeleteDialogOpen(false);
      toast.success("账号已完成注销处理");
      router.push("/");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 border-t border-[var(--hp-divider)] pt-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wide text-[var(--hp-text-secondary)]">
          账号生命周期与资料管理
        </h2>
        <Link
          href={`/u/${encodeURIComponent(currentUsername)}`}
          className="text-xs text-[var(--hp-accent)] hover:underline"
        >
          查看公开主页
        </Link>
      </div>

      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}
      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card className="p-3.5 text-xs">
          <form onSubmit={handleEmailChange} className="space-y-2">
            <div className="font-medium text-[var(--hp-text-primary)]">更换绑定邮箱（须先重验证）</div>
            <p className="text-[var(--hp-text-muted)]">
              新邮箱验证确认前，原邮箱及当前登录状态保持有效。
            </p>
            <div className="flex gap-1.5 pt-0.5">
              <Input
                type="email"
                size="sm"
                required
                placeholder="输入新邮箱地址"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="h-7 min-w-0 flex-1 text-xs"
              />
              <Button type="submit" size="xs" disabled={busy}>
                发送验证
              </Button>
            </div>
          </form>
        </Card>

        <Card className="p-3.5 text-xs">
          <form onSubmit={handleUsernameChange} className="space-y-2">
            <div className="font-medium text-[var(--hp-text-primary)]">
              修改用户名（冷却期 {cooldownDays} 天）
            </div>
            <p className="text-[var(--hp-text-muted)]">
              3–20 位 ASCII 字母、数字或下划线；旧用户名保留重定向别名。
            </p>
            <div className="flex gap-1.5 pt-0.5">
              <Input
                type="text"
                size="sm"
                required
                minLength={3}
                maxLength={20}
                pattern="[A-Za-z0-9_]{3,20}"
                placeholder="输入新用户名"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="h-7 min-w-0 flex-1 text-xs"
              />
              <Button type="submit" size="xs" disabled={busy}>
                修改
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <Card className="border-[var(--hp-error-border)] bg-[var(--hp-error-bg)]/45 p-3.5 text-xs">
        <form onSubmit={handleDeleteRequest} className="space-y-2.5">
          <div className="font-semibold text-[var(--hp-error-fg)]">
            注销账户（高风险不可逆操作 · 须先完成重验证）
          </div>
          <p className="text-[var(--hp-text-secondary)]">
            注销后将立即吊销全部登录会话并匿名化身份；原邮箱可重新验证注册，但原用户名（{currentUsername}）与历史别名将永久保留以防冒用。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              size="sm"
              placeholder={`输入 ${currentUsername} 确认注销`}
              value={confirmDeleteText}
              onChange={(e) => setConfirmDeleteText(e.target.value)}
              className="h-8 min-w-[180px] flex-1 text-xs"
            />
            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
              确认永久注销
            </Button>
          </div>
        </form>
      </Card>

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="确认永久注销账户"
        description={`您正准备永久注销账号 ${currentUsername}。此操作不可恢复，将立即吊销全部登录会话。`}
        confirmText="确认永久注销"
        destructive
        loading={busy}
        onConfirm={handleConfirmDeleteAccount}
      />
    </div>
  );
}
