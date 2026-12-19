"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { ExternalLink, Trash2, Upload } from "lucide-react";
import {
  Alert,
  Avatar,
  Button,
  buttonVariants,
  Card,
  FormField,
  Input,
  Textarea,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";

export interface SettingsProfileFormProps {
  currentUsername: string;
  initialBio: string | null;
  initialAvatarUrl?: string | null;
  cooldownDays: number;
  trustLevel: number;
  manualOverride?: boolean;
}

/**
 * 「个人资料」设置表单：
 * 管理公开头像、用户名与个人简介，并清晰告知旧主页重定向与修改冷却规则。
 */
export function SettingsProfileForm({
  currentUsername,
  initialBio,
  initialAvatarUrl = null,
  cooldownDays,
  trustLevel,
  manualOverride = false,
}: SettingsProfileFormProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [username, setUsername] = useState(currentUsername);
  const [newUsername, setNewUsername] = useState("");
  const [bio, setBio] = useState(initialBio ?? "");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [savingBio, setSavingBio] = useState(false);
  const [savingUsername, setSavingUsername] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleAvatarFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setError("头像图片大小不能超过 2 MB");
      return;
    }

    setSavingAvatar(true);
    setNotice(null);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/v1/auth/avatar", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        avatarUrl?: string;
        error?: { message?: string };
      };
      if (!res.ok || !data.avatarUrl) {
        setError(data.error?.message ?? "头像上传失败，请稍后重试");
        return;
      }
      setAvatarUrl(data.avatarUrl);
      const msg = "头像已更新，全站已同步生效。";
      setNotice(msg);
      toast.success(msg);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSavingAvatar(false);
    }
  }

  async function handleRemoveAvatar() {
    setSavingAvatar(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/avatar", {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "恢复默认头像失败，请稍后重试");
        return;
      }
      setAvatarUrl(null);
      const msg = "已恢复默认首字母头像。";
      setNotice(msg);
      toast.success(msg);
      router.refresh();
    } catch {
      setError("网络请求失败，请稍后重试");
    } finally {
      setSavingAvatar(false);
    }
  }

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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Avatar name={username} src={avatarUrl} size="xl" />
            <div>
              <div className="text-xs text-[var(--hp-text-muted)]">当前公开身份</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold text-[var(--hp-text-primary)]">
                  @{username}
                </span>
                <span className="rounded-full bg-[var(--hp-surface-sunken)] px-2.5 py-0.5 text-xs text-[var(--hp-text-secondary)]">
                  信任等级 {trustLevel} 级 · {manualOverride ? "管理员设定" : "社区自动评估"}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--hp-text-muted)]">
                支持 PNG、JPEG、WebP（不超过 2 MB），上传后自动裁切为 256×256 并清除隐私元数据。
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid="avatar-file-input"
              onChange={(event) => void handleAvatarFileChange(event)}
              className="sr-only"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={savingAvatar}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{avatarUrl ? "更换头像" : "上传头像"}</span>
            </Button>
            {avatarUrl ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingAvatar}
                onClick={() => void handleRemoveAvatar()}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>恢复默认</span>
              </Button>
            ) : null}
            <Link
              href={`/u/${encodeURIComponent(username)}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>预览公开主页</span>
            </Link>
          </div>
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
