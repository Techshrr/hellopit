"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, ConfirmDialog, FormField, Input, toast } from "@/components/ui";
import type { AccountCredentialsSummary } from "@/modules/identity";
import { SettingsReauthBanner } from "./SettingsReauthBanner";

export interface SettingsDeleteAccountPanelProps {
  currentUsername: string;
  initialSummary: AccountCredentialsSummary;
}

/**
 * 「注销账号」独立危险操作面板：
 * 前置身份重验证、清晰列出不可逆影响范围，并要求完整输入当前用户名与二次弹窗确认。
 */
export function SettingsDeleteAccountPanel({
  currentUsername,
  initialSummary,
}: SettingsDeleteAccountPanelProps) {
  const router = useRouter();
  const [summary, setSummary] = useState(initialSummary);
  const [confirmDeleteText, setConfirmDeleteText] = useState("");
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refreshSummary() {
    const res = await fetch("/api/v1/auth/credentials");
    if (res.ok) {
      setSummary((await res.json()) as AccountCredentialsSummary);
    }
  }

  function handleDeleteRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmDeleteText.trim() !== currentUsername) {
      setError(`请输入当前用户名 "${currentUsername}" 以继续`);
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
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        const msg = data.error?.message ?? "注销失败，请先在上方完成身份验证";
        setError(msg);
        toast.error(msg);
        setDeleteDialogOpen(false);
        return;
      }
      setDeleteDialogOpen(false);
      toast.success("账号已完成注销处理");
      router.push("/");
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <SettingsReauthBanner
        summary={summary}
        onReauthenticated={refreshSummary}
        promptText="永久注销账号前，请先确认您的当前身份："
      />

      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <Card className="border-[var(--hp-error-border)] p-5 space-y-4">
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-[var(--hp-error-fg)]">
            永久注销当前账号（不可恢复）
          </h2>
          <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--hp-text-secondary)]">
            <li>提交注销后，您所有设备上的登录状态将立即失效并无法再使用该账号登录。</li>
            <li>您的个人绑定邮箱与第三方授权记录将被解除与该账户的身份关联。</li>
            <li>为防止他人冒用身份，原用户名（@{currentUsername}）与历史跳转别名将被永久保留，无法再次注册。</li>
            <li>如您名下仍有进行中的交易记录或合规留存义务，相关记录将按平台《隐私政策》规定依法留存必要审计副本。</li>
          </ul>
        </div>

        <form onSubmit={handleDeleteRequest} className="space-y-3 border-t border-[var(--hp-divider)] pt-4">
          <FormField
            label={`输入当前用户名「${currentUsername}」确认操作`}
            htmlFor="delete-account-confirm-input"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="delete-account-confirm-input"
                type="text"
                placeholder={`输入 ${currentUsername}`}
                value={confirmDeleteText}
                onChange={(e) => setConfirmDeleteText(e.target.value)}
                className="max-w-xs flex-1"
              />
              <Button type="submit" variant="destructive" size="md" disabled={busy}>
                申请永久注销
              </Button>
            </div>
          </FormField>
        </form>
      </Card>

      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title="确认永久注销账户"
        description={`您正准备永久注销账号 ${currentUsername}。此操作不可恢复，将立即清空所有设备登录状态。`}
        confirmText="确认永久注销"
        destructive
        loading={busy}
        onConfirm={handleConfirmDeleteAccount}
      />
    </div>
  );
}
