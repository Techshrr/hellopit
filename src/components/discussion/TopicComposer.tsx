"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ImageUploadZone, type UploadedImageInfo } from "@/components/media/ImageUploadZone";
import type { PublicNode } from "@/modules/taxonomy";
import { formatMerchantRole } from "@/shared/copy/labels";
import { MarkdownContent } from "./MarkdownContent";
import {
  CONTACT_VISIBILITIES,
  TRADE_CURRENCIES,
  TRADE_KINDS,
  type ContactVisibility,
  type TradeCurrency,
  type TradeKind,
} from "@/shared/config/v1-defaults";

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
  const [nodeSlug, setNodeSlug] = useState(
    initialNodeSlug || nodes[0]?.slug || ""
  );
  const selectedNode = nodes.find((n) => n.slug === nodeSlug) ?? null;
  const [selectedMerchantPublicId, setSelectedMerchantPublicId] = useState<string>("");
  const canPublishTrade =
    viewerTrustLevel >= 3 || selectedMerchantPublicId.length > 0;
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
        setError(data.error?.message ?? "发布 Topic 失败，请检查内容后重试");
        return;
      }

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
        <div
          role="alert"
          className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
        <div>
          <label
            htmlFor="topic-node"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            所属版块节点
          </label>
          <select
            id="topic-node"
            value={nodeSlug}
            required
            onChange={(e) => {
              const nextSlug = e.target.value;
              setNodeSlug(nextSlug);
              const nextNode = nodes.find((n) => n.slug === nextSlug);
              setPublishAsTrade(Boolean(nextNode?.isTradeEnabled && viewerTrustLevel >= 3));
            }}
            className="hp-input mt-1 h-9 px-2 text-xs"
          >
            {nodes.map((node) => (
              <option key={node.slug} value={node.slug}>
                {node.tabName} / {node.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="topic-title"
            className="block text-xs font-medium text-[var(--hp-text-secondary)]"
          >
            主题标题（3–160 字符）
          </label>
          <input
            id="topic-title"
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="简洁准确地概括讨论问题或交易内容"
            className="hp-input mt-1 h-9 px-3 text-sm"
          />
        </div>
      </div>

      {selectedNode?.isTradeEnabled ? (
        <div className="space-y-3 rounded-lg border border-amber-300/80 bg-amber-50/50 p-3.5 text-xs dark:border-amber-800/60 dark:bg-amber-950/30">
          {eligibleMerchants.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="font-medium text-[var(--hp-text-secondary)]">
                发布身份：
              </label>
              <select
                value={selectedMerchantPublicId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedMerchantPublicId(val);
                  if (!val && viewerTrustLevel < 3) {
                    setPublishAsTrade(false);
                  }
                }}
                className="hp-input h-8 w-auto px-2 text-xs"
              >
                <option value="">个人社区账号（TL{viewerTrustLevel}）</option>
                {eligibleMerchants.map((m) => (
                  <option key={m.publicId} value={m.publicId}>
                    认证商家：{m.displayName}（{formatMerchantRole(m.role)}，豁免 TL0–TL2 门槛）
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-medium text-[var(--hp-text)]">
              <input
                type="checkbox"
                checked={publishAsTrade}
                disabled={!canPublishTrade}
                onChange={(e) => setPublishAsTrade(e.target.checked)}
              />
              <span>作为交易主题发布</span>
            </label>
            {!canPublishTrade ? (
              <span className="text-[11px] text-amber-800 dark:text-amber-300">
                当前信任等级 TL{viewerTrustLevel}，需达到 TL3 或代表已认证商家才可发布交易主题
              </span>
            ) : null}
          </div>

          {publishAsTrade ? (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] text-neutral-600 dark:text-neutral-400">
                  交易类型
                </label>
                <select
                  value={tradeKind}
                  onChange={(e) => setTradeKind(e.target.value as TradeKind)}
                  className="mt-1 h-8 w-full rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                >
                  {TRADE_KIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-600 dark:text-neutral-400">
                  价格与币种
                </label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    type="text"
                    value={priceAmount}
                    onChange={(e) => setPriceAmount(e.target.value)}
                    placeholder="如 199.00"
                    className="h-8 min-w-0 flex-1 rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                  />
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as TradeCurrency)}
                    className="h-8 rounded border border-neutral-300 bg-white px-1.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                  >
                    {TRADE_CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300">
                  <input
                    type="checkbox"
                    checked={isNegotiable}
                    onChange={(e) => setIsNegotiable(e.target.checked)}
                  />
                  <span>支持面议（出售未填金额时必选）</span>
                </label>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] text-neutral-600 dark:text-neutral-400">
                  可选外部联系方式（绝不写入正文与公开搜索）
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="如 Telegram / 邮箱（可选）"
                  className="mt-1 h-8 w-full rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-600 dark:text-neutral-400">
                  联系方式可见门槛
                </label>
                <select
                  value={contactVisibility}
                  onChange={(e) =>
                    setContactVisibility(e.target.value as ContactVisibility)
                  }
                  className="mt-1 h-8 w-full rounded border border-neutral-300 bg-white px-2 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                >
                  <option value="member">所有已验证会员</option>
                  <option value="tl1">仅 TL1 及以上会员</option>
                </select>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex items-center justify-between border-b border-[var(--hp-border)] pb-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("edit")}
              className={`hp-btn hp-btn-sm ${
                activeTab === "edit" ? "hp-btn-primary" : "hp-btn-ghost"
              }`}
            >
              Markdown 编辑
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchPreview()}
              className={`hp-btn hp-btn-sm ${
                activeTab === "preview" ? "hp-btn-primary" : "hp-btn-ghost"
              }`}
            >
              渲染预览
            </button>
          </div>
          {uploadedAssetIds.length > 0 ? (
            <span className="text-[11px] text-[var(--hp-text-muted)]">
              已附带 {uploadedAssetIds.length} 张上传图片
            </span>
          ) : null}
        </div>

        {activeTab === "edit" ? (
          <textarea
            id="topic-body"
            required
            rows={12}
            value={bodyMarkdown}
            onChange={(e) => setBodyMarkdown(e.target.value)}
            placeholder="支持 GFM 表格、语言标注代码块（如 ```ts）与安全图片粘贴上传，不支持原始 HTML"
            className="hp-input p-3 font-mono text-xs"
          />
        ) : (
          <div className="min-h-[220px] rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface-subtle)] p-4 text-sm">
            <MarkdownContent html={previewHtml ?? "<p>正在加载预览...</p>"} />
          </div>
        )}

        <ImageUploadZone onUploaded={handleImageUploaded} />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting || nodes.length === 0}
          className="hp-btn hp-btn-primary h-10 px-6 text-sm"
        >
          {submitting ? "发布中..." : "发布主题"}
        </button>
      </div>
    </form>
  );
}
