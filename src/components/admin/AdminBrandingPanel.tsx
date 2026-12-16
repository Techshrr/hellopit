"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ImagePlus, RotateCcw, Save, Upload } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  HelloPitLogoMark,
  Input,
  Textarea,
  toast,
} from "@/components/ui";
import { cn } from "@/design-system";
import {
  BRAND_ASSET_SLOTS,
  BRAND_ASSET_SPECS,
  createDefaultSiteBasicSettings,
  createEmptyPublicSiteBranding,
  type BrandAssetSlot,
  type PublicSiteBranding,
  type SiteBasicSettings,
} from "@/shared/branding/specs";

export interface AdminBrandingPanelProps {
  initialBranding?: PublicSiteBranding | null;
  initialSettings?: SiteBasicSettings | null;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminBrandingPanel({
  initialBranding,
  initialSettings,
  onNotice,
  onError,
}: AdminBrandingPanelProps) {
  const router = useRouter();
  const [branding, setBranding] = useState<PublicSiteBranding>(
    initialBranding ?? createEmptyPublicSiteBranding()
  );
  const [settingsForm, setSettingsForm] = useState<SiteBasicSettings>(
    initialSettings ?? createDefaultSiteBasicSettings()
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [resetSettingsOpen, setResetSettingsOpen] = useState(false);

  const [selectedFiles, setSelectedFiles] = useState<Partial<Record<BrandAssetSlot, File | null>>>({});
  const [busySlot, setBusySlot] = useState<BrandAssetSlot | null>(null);
  const [resetTarget, setResetTarget] = useState<BrandAssetSlot | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);

  async function handleSaveSiteSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    setPanelError(null);
    setPanelNotice(null);

    try {
      const res = await fetch("/api/v1/admin/branding/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          siteName: settingsForm.siteName,
          shortName: settingsForm.shortName,
          tagline: settingsForm.tagline,
          description: settingsForm.description,
          copyright: settingsForm.copyright,
          contactEmail: settingsForm.contactEmail,
          contactUrl: settingsForm.contactUrl,
          seoTitleTemplate: settingsForm.seoTitleTemplate,
          seoKeywords: settingsForm.seoKeywords,
          seoDescription: settingsForm.seoDescription,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: SiteBasicSettings;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        const msg = data.error?.message ?? "保存网站基本信息失败，请检查表单输入。";
        setPanelError(msg);
        onError?.(msg);
        return;
      }
      setSettingsForm(data.settings);
      const msg = "网站基本信息与 SEO 配置已保存并刷新全站缓存。";
      setPanelNotice(msg);
      onNotice?.(msg);
      toast.success("网站基本信息已保存并即时生效");
      router.refresh();
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleConfirmResetSettings() {
    if (savingSettings) return;
    setSavingSettings(true);
    setPanelError(null);
    setPanelNotice(null);

    try {
      const res = await fetch("/api/v1/admin/branding/settings", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: SiteBasicSettings;
        error?: { message?: string };
      };
      if (!res.ok || !data.settings) {
        const msg = data.error?.message ?? "恢复默认网站基本信息失败。";
        setPanelError(msg);
        onError?.(msg);
        return;
      }
      setSettingsForm(data.settings);
      setResetSettingsOpen(false);
      const msg = "网站基本信息与 SEO 已恢复为系统默认设置。";
      setPanelNotice(msg);
      onNotice?.(msg);
      toast.success("已恢复默认网站基本信息");
      router.refresh();
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleUpload(slot: BrandAssetSlot) {
    const file = selectedFiles[slot];
    if (!file || busySlot) return;

    const spec = BRAND_ASSET_SPECS[slot];
    if (file.size > spec.maxBytes) {
      const msg = `${spec.label}文件体积超出限制（最大 ${formatFileSize(spec.maxBytes)}）。`;
      setPanelError(msg);
      onError?.(msg);
      return;
    }

    setBusySlot(slot);
    setPanelError(null);
    setPanelNotice(null);

    try {
      const formData = new FormData();
      formData.append("slot", slot);
      formData.append("file", file);

      const res = await fetch("/api/v1/admin/branding/assets", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        branding?: PublicSiteBranding;
        error?: { message?: string };
      };

      if (!res.ok || !data.branding) {
        const msg = data.error?.message ?? `上传${spec.label}失败，请检查文件格式与尺寸要求。`;
        setPanelError(msg);
        onError?.(msg);
        return;
      }

      setBranding(data.branding);
      setSelectedFiles((prev) => ({ ...prev, [slot]: null }));
      const msg = `${spec.label}已更新并刷新全站页面缓存。`;
      setPanelNotice(msg);
      onNotice?.(msg);
      toast.success("品牌资产已保存并即时生效");
      router.refresh();
    } finally {
      setBusySlot(null);
    }
  }

  async function handleConfirmReset() {
    if (!resetTarget || busySlot) return;
    const slot = resetTarget;
    const spec = BRAND_ASSET_SPECS[slot];
    setBusySlot(slot);
    setPanelError(null);
    setPanelNotice(null);

    try {
      const res = await fetch(`/api/v1/admin/branding/assets/${encodeURIComponent(slot)}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as {
        branding?: PublicSiteBranding;
        error?: { message?: string };
      };

      if (!res.ok || !data.branding) {
        const msg = data.error?.message ?? `恢复${spec.label}默认配置失败。`;
        setPanelError(msg);
        onError?.(msg);
        return;
      }

      setBranding(data.branding);
      setResetTarget(null);
      const msg = `${spec.label}已恢复为系统默认标识并刷新全站缓存。`;
      setPanelNotice(msg);
      onNotice?.(msg);
      toast.success("已恢复默认品牌标识");
      router.refresh();
    } finally {
      setBusySlot(null);
    }
  }

  return (
    <div id="admin-branding" className="space-y-5">
      {panelError ? (
        <Alert variant="error" title="配置处理失败">
          {panelError}
        </Alert>
      ) : null}
      {panelNotice ? (
        <Alert variant="success" title="配置已更新">
          {panelNotice}
        </Alert>
      ) : null}

      {/* 1. 网站基本信息与 SEO 设置（PostgreSQL 持久化，容器重建与升级不丢失） */}
      <Card id="admin-site-basic-settings">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>网站基本信息与 SEO 设置</CardTitle>
              <CardDescription>
                配置全站显示名称、副标题、简介、版权声明、官方联系方式与基础 SEO 信息；数据持久化存储于 PostgreSQL 并即时刷新全站缓存，容器重建或升级不会丢失。
              </CardDescription>
            </div>
            <Badge variant="info">持久化存储</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveSiteSettings} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="网站名称" htmlFor="site-setting-name" required>
                <Input
                  id="site-setting-name"
                  type="text"
                  required
                  maxLength={40}
                  value={settingsForm.siteName}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, siteName: e.target.value }))
                  }
                  placeholder="HelloPit"
                />
              </FormField>

              <FormField label="网站简称" htmlFor="site-setting-short-name" required>
                <Input
                  id="site-setting-short-name"
                  type="text"
                  required
                  maxLength={20}
                  value={settingsForm.shortName}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, shortName: e.target.value }))
                  }
                  placeholder="HelloPit"
                />
              </FormField>

              <FormField label="网站副标题" htmlFor="site-setting-tagline" required className="sm:col-span-2">
                <Input
                  id="site-setting-tagline"
                  type="text"
                  required
                  maxLength={120}
                  value={settingsForm.tagline}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, tagline: e.target.value }))
                  }
                  placeholder="克制秩序与现代互动兼备的技术社区与轻量交易信息平台"
                />
              </FormField>

              <FormField label="网站描述" htmlFor="site-setting-desc" required className="sm:col-span-2">
                <Textarea
                  id="site-setting-desc"
                  rows={2}
                  required
                  maxLength={320}
                  value={settingsForm.description}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </FormField>

              <FormField label="版权声明" htmlFor="site-setting-copyright" required>
                <Input
                  id="site-setting-copyright"
                  type="text"
                  required
                  maxLength={120}
                  value={settingsForm.copyright}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, copyright: e.target.value }))
                  }
                  placeholder="© 2026 HelloPit"
                />
              </FormField>

              <FormField label="官方联系邮箱（可选）" htmlFor="site-setting-email">
                <Input
                  id="site-setting-email"
                  type="email"
                  maxLength={160}
                  value={settingsForm.contactEmail}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, contactEmail: e.target.value }))
                  }
                  placeholder="support@example.com"
                />
              </FormField>

              <FormField
                label="官方联系页面链接"
                htmlFor="site-setting-contact-url"
                description="支持站内路径（以 / 开头）或 https 地址"
              >
                <Input
                  id="site-setting-contact-url"
                  type="text"
                  maxLength={240}
                  value={settingsForm.contactUrl}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, contactUrl: e.target.value }))
                  }
                  placeholder="/help#contact"
                />
              </FormField>

              <FormField
                label="SEO 标题模板"
                htmlFor="site-setting-seo-tpl"
                description="支持 {title} 与 {siteName} 占位符"
                required
              >
                <Input
                  id="site-setting-seo-tpl"
                  type="text"
                  required
                  maxLength={80}
                  value={settingsForm.seoTitleTemplate}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, seoTitleTemplate: e.target.value }))
                  }
                  placeholder="{title} — {siteName}"
                />
              </FormField>

              <FormField label="SEO 关键词" htmlFor="site-setting-seo-keywords" className="sm:col-span-2">
                <Input
                  id="site-setting-seo-keywords"
                  type="text"
                  maxLength={240}
                  value={settingsForm.seoKeywords}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, seoKeywords: e.target.value }))
                  }
                  placeholder="以英文逗号分隔的关键词"
                />
              </FormField>

              <FormField label="SEO 默认摘要描述" htmlFor="site-setting-seo-desc" className="sm:col-span-2">
                <Textarea
                  id="site-setting-seo-desc"
                  rows={2}
                  maxLength={320}
                  value={settingsForm.seoDescription}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, seoDescription: e.target.value }))
                  }
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hp-divider)] pt-3">
              <span className="text-xs text-[var(--hp-text-muted)]">
                {settingsForm.updatedAt
                  ? `最近保存于 ${settingsForm.updatedAt.slice(0, 19).replace("T", " ")}`
                  : "当前使用系统默认站点信息"}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={savingSettings}
                  onClick={() => setResetSettingsOpen(true)}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>恢复默认信息</span>
                </Button>
                <Button type="submit" size="sm" loading={savingSettings}>
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>保存网站设置</span>
                </Button>
              </div>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 2. 网站品牌视觉资产（5 槽位动态上传） */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle>网站品牌资产与标识设置</CardTitle>
              <CardDescription>
                统一管理全站亮暗主题标志、浏览器图标、系统邮件顶部标志与分享封面图；上传后自动完成安全转码、去除元信息并刷新缓存，无需重新构建或重启服务。
              </CardDescription>
            </div>
            <Badge variant="info">支持即时缓存刷新</Badge>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {BRAND_ASSET_SLOTS.map((slot) => {
              const spec = BRAND_ASSET_SPECS[slot];
              const asset = branding.assets[slot];
              const selected = selectedFiles[slot] ?? null;
              const isBusy = busySlot === slot;

              return (
                <div
                  key={slot}
                  data-testid={`brand-slot-${slot}`}
                  className="flex flex-col justify-between gap-3 rounded-[var(--hp-radius-lg)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)]/55 p-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--hp-text-primary)]">{spec.label}</h3>
                      {asset ? (
                        <Badge variant="success" className="font-mono">
                          已配置 · 版本 {asset.version}
                        </Badge>
                      ) : (
                        <Badge variant="neutral">默认标识</Badge>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-[var(--hp-text-secondary)]">
                      {spec.description}
                    </p>

                    <div className="space-y-0.5 text-[11px] text-[var(--hp-text-muted)]">
                      <div>{spec.recommendedSize}</div>
                      <div>{spec.acceptHint}（系统自动剔除元信息与矢量脚本）</div>
                    </div>

                    <div
                      className={cn(
                        "flex min-h-[88px] items-center justify-center rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] p-3",
                        spec.previewSurface === "dark"
                          ? "bg-[#151a23] text-[#e8ecf4]"
                          : spec.previewSurface === "checker"
                            ? "bg-[var(--hp-surface-secondary)] text-[var(--hp-text-primary)]"
                            : "bg-[#fcfcfd] text-[#131a26]"
                      )}
                    >
                      {asset ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={asset.url}
                          alt={spec.label}
                          data-testid={`brand-preview-${slot}`}
                          className={cn(
                            "object-contain",
                            slot === "og_image" ? "max-h-24 w-auto rounded-[var(--hp-radius-sm)]" : "max-h-12 max-w-[200px]"
                          )}
                        />
                      ) : slot === "og_image" ? (
                        <div className="flex items-center gap-2 text-xs text-[var(--hp-text-muted)]">
                          <ImagePlus className="h-4 w-4" aria-hidden="true" />
                          <span>暂未设置自定义分享封面</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-2 text-sm font-bold">
                          <HelloPitLogoMark size={slot === "favicon" ? 32 : 26} />
                          {slot !== "favicon" ? <span>{settingsForm.siteName}</span> : null}
                        </div>
                      )}
                    </div>

                    {asset ? (
                      <div className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
                        当前尺寸：{asset.width} × {asset.height} 像素 · 体积：{formatFileSize(asset.sizeBytes)}
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-2 border-t border-[var(--hp-divider)] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--hp-text-primary)] hover:bg-[var(--hp-surface-hover)]">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>选择图片</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          data-testid={`brand-file-${slot}`}
                          className="sr-only"
                          disabled={busySlot !== null}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            setSelectedFiles((prev) => ({ ...prev, [slot]: file }));
                            setPanelError(null);
                          }}
                        />
                      </label>

                      <Button
                        type="button"
                        size="sm"
                        loading={isBusy}
                        disabled={!selected || (busySlot !== null && !isBusy)}
                        onClick={() => void handleUpload(slot)}
                      >
                        上传并生效
                      </Button>

                      {asset ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busySlot !== null}
                          onClick={() => setResetTarget(slot)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>恢复默认</span>
                        </Button>
                      ) : null}
                    </div>

                    {selected ? (
                      <p className="truncate text-[11px] text-[var(--hp-accent)]">
                        待上传文件：{selected.name}（{formatFileSize(selected.size)}）
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={resetTarget !== null}
        onOpenChange={(next) => !next && setResetTarget(null)}
        title={`恢复${resetTarget ? BRAND_ASSET_SPECS[resetTarget].label : "品牌资产"}为默认标识`}
        description="确定清除当前自定义图片并回退至系统内置几何徽标吗？清除后将同步刷新全站页面与缓存参数。"
        confirmText="确认恢复默认"
        destructive
        loading={resetTarget !== null && busySlot === resetTarget}
        onConfirm={handleConfirmReset}
      />

      <ConfirmDialog
        open={resetSettingsOpen}
        onOpenChange={setResetSettingsOpen}
        title="恢复默认网站基本信息"
        description="确定将网站名称、副标题、描述、版权声明及基础 SEO 恢复为系统默认设置吗？"
        confirmText="确认恢复默认"
        destructive
        loading={savingSettings}
        onConfirm={handleConfirmResetSettings}
      />
    </div>
  );
}
