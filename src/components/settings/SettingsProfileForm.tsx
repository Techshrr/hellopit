"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, buttonVariants, Card, FormField, Input, Textarea, toast } from "@/components/ui";
import { cn } from "@/design-system";

export interface SettingsProfileFormProps {
  currentUsername: string;
  initialBio: string | null;
  cooldownDays: number;
  trustLevel: number;
  manualOverride?: boolean;
}

/**
 * 「个人资料」设置表单：
 * 管理公开用户名与个人简介，并清晰告知旧主页重定向与修改冷却规则。
 */
export function SettingsProfileForm({
  currentUsername,
  initialBio,
  cooldownDays,
  trustLevel,
  manualOverride = false,
}: SettingsProfileFormProps) {
  const router = useRouter();
  const [username, setUsername] = useState(currentUsername);
  const [newUsername, setNewUsername] = useState("");
  const [bio, setBio] = useState(initialBio ?? "");
  const [savingBio, setSavingBio] = useState(false);
  const [savingUsername, setSavingUsername] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSaveBio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingBio(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bio }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        profile?: { bio?: string | null };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "保存个人简介失败");
        return;
      }
      setBio(data.profile?.bio ?? "");
      const msg = "个人简介已更新，公开个人主页已同步展示。";
      setNotice(msg);
      toast.success(msg);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSavingBio(false);
    }
  }

  async function handleChangeUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingUsername(true);
    setNotice(null);
    setError(null);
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
      const updated = data.username ?? newUsername.trim();
      setUsername(updated);
      setNewUsername("");
      const msg = `用户名已变更为 ${updated}，原主页链接会自动跳转至新地址。`;
      setNotice(msg);
      toast.success(msg);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSavingUsername(false);
    }
  }

  return (
    <div className="space-y-5">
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

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--hp-text-muted)]">当前公开身份</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-[var(--hp-text-primary)]">
                @{username}
              </span>
              <span className="rounded-[var(--hp-radius-full)] bg-[var(--hp-surface-sunken)] px-2.5 py-0.5 text-xs text-[var(--hp-text-secondary)]">
                信任等级 {trustLevel} 级 · {manualOverride ? "管理员设定" : "社区自动评估"}
              </span>
            </div>
          </div>
          <Link
            href={`/u/${encodeURIComponent(username)}`}
            className={cn(buttonVariants({ variant: "secondary", size: "sm" }))}
          >
            预览公开个人主页
          </Link>
        </div>
      </Card>

      <Card className="p-5">
        <form onSubmit={handleSaveBio} className="space-y-4">
          <FormField
            label="个人简介"
            htmlFor="settings-profile-bio"
            description="展示在公开个人主页顶部，适合介绍关注的技术方向、项目或日常协作偏好（最多 280 字）。"
          >
            <Textarea
              id="settings-profile-bio"
              rows={4}
              maxLength={280}
              placeholder="例如：关注云原生基础设施、Go 与 Rust 工具链开发，欢迎同好交流。"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
            />
          </FormField>
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--hp-text-muted)]">
            <span className="tabular-nums">{bio.length} / 280 字</span>
            <Button type="submit" size="sm" loading={savingBio}>
              保存个人简介
            </Button>
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <form onSubmit={handleChangeUsername} className="space-y-4">
          <FormField
            label="更改用户名"
            htmlFor="settings-new-username"
            description={`支持 3–20 位英文字母、数字或下划线；每次修改后需间隔 ${cooldownDays} 天才可再次变更，旧用户名会自动保留跳转到新主页。`}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="settings-new-username"
                type="text"
                required
                minLength={3}
                maxLength={20}
                pattern="[A-Za-z0-9_]{3,20}"
                placeholder="输入新的用户名"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="max-w-xs flex-1"
              />
              <Button type="submit" variant="secondary" size="md" loading={savingUsername}>
                确认修改
              </Button>
            </div>
          </FormField>
        </form>
      </Card>
    </div>
  );
}
