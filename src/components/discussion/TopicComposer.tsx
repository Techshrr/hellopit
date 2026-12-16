"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ImageUploadZone, type UploadedImageInfo } from "@/components/media/ImageUploadZone";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  FormField,
  Input,
  NativeSelect,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from "@/components/ui";
import type { PublicNode } from "@/modules/taxonomy";
import {
  CONTACT_VISIBILITIES,
  TRADE_CURRENCIES,
  TRADE_KINDS,
  type ContactVisibility,
  type TradeCurrency,
  type TradeKind,
} from "@/shared/config/v1-defaults";
import { formatMerchantRole } from "@/shared/copy/labels";
import { MarkdownContent } from "./MarkdownContent";

const TRADE_KIND_OPTIONS: Array<{ value: TradeKind; label: string }> = [
  { value: "sell", label: "出售" },
  { value: "buy", label: "求购" },
  { value: "service", label: "服务" },
  { value: "deal", label: "优惠" },
];

export interface EligibleMerchantOption {
  publicId: string;
  slug: string;
  displayName: string;
  role: "owner" | "trade_manager";
}

export function TopicComposer({
  nodes,
  initialNodeSlug,
  viewerTrustLevel = 0,
  eligibleMerchants = [],
}: {
  nodes: PublicNode[];
  initialNodeSlug?: string;
  viewerTrustLevel?: number;
  eligibleMerchants?: EligibleMerchantOption[];
}) {
  const router = useRouter();
  const [nodeSlug, setNodeSlug] = useState(initialNodeSlug || nodes[0]?.slug || "");
  const selectedNode = nodes.find((n) => n.slug === nodeSlug) ?? null;
  const [selectedMerchantPublicId, setSelectedMerchantPublicId] = useState<string>("");
  const canPublishTrade = viewerTrustLevel >= 3 || selectedMerchantPublicId.length > 0;
  const [publishAsTrade, setPublishAsTrade] = useState(
    Boolean(selectedNode?.isTradeEnabled && viewerTrustLevel >= 3)
  );
  const [tradeKind, setTradeKind] = useState<TradeKind>(TRADE_KINDS[0]);
  const [priceAmount, setPriceAmount] = useState("");
  const [currency, setCurrency] = useState<TradeCurrency>(TRADE_CURRENCIES[0]);
  const [isNegotiable, setIsNegotiable] = useState(false);
  const [contactInfo, setContactInfo] = useState("");
  const [contactVisibility, setContactVisibility] = useState<ContactVisibility>(
    CONTACT_VISIBILITIES[0]
  );
  const [title, setTitle] = useState("");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [uploadedAssetIds, setUploadedAssetIds] = useState<string[]>([]);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"edit" | "preview">("edit");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleImageUploaded(asset: UploadedImageInfo) {
    setUploadedAssetIds((prev) =>
      prev.includes(asset.publicId) ? prev : [...prev, asset.publicId]
    );
    setBodyMarkdown((prev) => {
      const prefix = prev && !prev.endsWith("\n") ? "\n" : "";
      return `${prev}${prefix}![图片](${asset.url})\n`;
    });
  }

  async function handleSwitchPreview() {
    setActiveTab("preview");
    setError(null);
    const res = await fetch("/api/v1/topics/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markdown: bodyMarkdown }),
    });
    if (res.ok) {
      const data = (await res.json()) as { html: string };
      setPreviewHtml(data.html);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        nodeSlug,
        title,
        bodyMarkdown,
        mediaAssetPublicIds: uploadedAssetIds,
      };
      if (selectedMerchantPublicId) {
        payload.partyType = "merchant";
        payload.merchantPublicId = selectedMerchantPublicId;
      }
      if (selectedNode?.isTradeEnabled && publishAsTrade) {
        payload.trade = {
          tradeKind,
          priceAmount: priceAmount.trim() || null,
          currency,
          isNegotiable,
          contactInfo: contactInfo.trim() || null,
          contactVisibility,
        };
      }

      const res = await fetch("/api/v1/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        topic?: { publicId: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.topic) {
        const msg = data.error?.message ?? "发布帖子失败，请检查内容后重试";
        setError(msg);
        toast.error(msg);
        return;
      }

      toast.success("帖子发布成功");
      router.push(`/t/${encodeURIComponent(data.topic.publicId)}`);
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[210px_1fr]">
        <FormField label="所属版块" htmlFor="topic-node" required>
          <NativeSelect
            id="topic-node"
            value={nodeSlug}
            required
            onChange={(e) => {
              const nextSlug = e.target.value;
              setNodeSlug(nextSlug);
              const nextNode = nodes.find((n) => n.slug === nextSlug);
              setPublishAsTrade(Boolean(nextNode?.isTradeEnabled && viewerTrustLevel >= 3));
            }}
          >
            {nodes.map((node) => (
              <option key={node.slug} value={node.slug}>
                {node.tabName} / {node.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>

        <FormField label="帖子标题" htmlFor="topic-title" required description="建议控制在 3–160 个字符内">
          <Input
            id="topic-title"
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="简洁准确地概括讨论问题或交易内容"
          />
        </FormField>
      </div>

      {selectedNode?.isTradeEnabled ? (
        <Card className="border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)]/45 p-3.5 text-xs space-y-3">
          {eligibleMerchants.length > 0 ? (
            <FormField label="发布身份">
              <NativeSelect
                selectSize="sm"
                value={selectedMerchantPublicId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedMerchantPublicId(val);
                  if (!val && viewerTrustLevel < 3) {
                    setPublishAsTrade(false);
                  }
                }}
              >
                <option value="">个人社区账号（信任等级 {viewerTrustLevel} 级）</option>
                {eligibleMerchants.map((m) => (
                  <option key={m.publicId} value={m.publicId}>
                    认证商家：{m.displayName}（{formatMerchantRole(m.role)}，不受个人等级门槛限制）
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="topic-publish-trade"
              className="inline-flex cursor-pointer items-center gap-2 font-medium text-[var(--hp-text-primary)]"
            >
              <Checkbox
                id="topic-publish-trade"
                checked={publishAsTrade}
                disabled={!canPublishTrade}
                onCheckedChange={(checked) => setPublishAsTrade(checked === true)}
              />
              <span>作为交易帖发布</span>
            </label>
            {!canPublishTrade ? (
              <span className="text-[11px] text-[var(--hp-warning-fg)]">
                当前信任等级为 {viewerTrustLevel} 级，需达到 3 级或代表已认证商家才可发布交易帖
              </span>
            ) : null}
          </div>

          {publishAsTrade ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label="交易类型">
                <NativeSelect
                  selectSize="sm"
                  value={tradeKind}
                  onChange={(e) => setTradeKind(e.target.value as TradeKind)}
                >
                  {TRADE_KIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>

              <FormField label="价格与币种">
                <div className="flex gap-1.5">
                  <Input
                    size="sm"
                    type="text"
                    value={priceAmount}
                    onChange={(e) => setPriceAmount(e.target.value)}
                    placeholder="如 199.00"
                    className="min-w-0 flex-1"
                  />
                  <NativeSelect
                    selectSize="sm"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as TradeCurrency)}
                    className="w-24"
                  >
                    {TRADE_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </FormField>

              <div className="flex items-end pb-1.5">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--hp-text-secondary)]">
                  <Checkbox
                    checked={isNegotiable}
                    onCheckedChange={(checked) => setIsNegotiable(checked === true)}
                  />
                  <span>支持面议（出售未填金额时必选）</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <FormField label="可选外部联系方式（绝不写入正文与公开搜索）">
                  <Input
                    size="sm"
                    type="text"
                    maxLength={300}
                    value={contactInfo}
                    onChange={(e) => setContactInfo(e.target.value)}
                    placeholder="如 Telegram / 邮箱（可选）"
                  />
                </FormField>
              </div>

              <FormField label="联系方式可见门槛">
                <NativeSelect
                  selectSize="sm"
                  value={contactVisibility}
                  onChange={(e) => setContactVisibility(e.target.value as ContactVisibility)}
                >
                  <option value="member">所有已验证会员</option>
                  <option value="tl1">仅信任等级 1 级及以上会员</option>
                </NativeSelect>
              </FormField>
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            value={activeTab}
            onValueChange={(val) => {
              if (val === "preview") {
                void handleSwitchPreview();
              } else {
                setActiveTab("edit");
              }
            }}
          >
            <TabsList variant="pill">
              <TabsTrigger variant="pill" value="edit">
                Markdown 编辑
              </TabsTrigger>
              <TabsTrigger variant="pill" value="preview">
                渲染预览
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {uploadedAssetIds.length > 0 ? (
            <span className="text-[11px] text-[var(--hp-text-muted)] tabular-nums">
              已附带 {uploadedAssetIds.length} 张上传图片
            </span>
          ) : null}
        </div>

        {activeTab === "edit" ? (
          <Textarea
            id="topic-body"
            required
            rows={12}
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            placeholder="支持 GFM 表格、语言标注代码块（如 ```ts）与安全图片粘贴上传，不支持原始 HTML"
            className="font-mono text-xs"
          />
        ) : (
          <div className="min-h-[220px] rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] p-4 text-sm">
            <MarkdownContent html={previewHtml ?? "<p>正在加载预览...</p>"} />
          </div>
        )}

        <ImageUploadZone onUploaded={handleImageUploaded} />
      </div>

      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={submitting} disabled={nodes.length === 0}>
          发布帖子
        </Button>
      </div>
    </form>
  );
}
