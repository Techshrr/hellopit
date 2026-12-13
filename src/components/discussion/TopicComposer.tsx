"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ImageUploadZone, type UploadedImageInfo } from "@/components/media/ImageUploadZone";
import type { PublicNode } from "@/modules/taxonomy";

export function TopicComposer({
  nodes,
  initialNodeSlug,
}: {
  nodes: PublicNode[];
  initialNodeSlug?: string;
}) {
  const router = useRouter();
  const [nodeSlug, setNodeSlug] = useState(
    initialNodeSlug || nodes[0]?.slug || ""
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
      const res = await fetch("/api/v1/topics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nodeSlug,
          title,
          bodyMarkdown,
          mediaAssetPublicIds: uploadedAssetIds,
        }),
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
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            所属 Node
          </label>
          <select
            id="topic-node"
            value={nodeSlug}
            required
            onChange={(e) => setNodeSlug(e.target.value)}
            className="mt-1 h-9 w-full rounded border border-neutral-300 bg-white px-2 text-xs text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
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
            className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
          >
            Topic 标题（3–160 字符）
          </label>
          <input
            id="topic-title"
            type="text"
            required
            minLength={3}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="简洁准确地概括主题问题或分享内容"
            className="mt-1 h-9 w-full rounded border border-neutral-300 bg-white px-3 text-sm text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between border-b border-neutral-200 pb-1.5 dark:border-neutral-800">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("edit")}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                activeTab === "edit"
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "text-neutral-600 dark:text-neutral-400"
              }`}
            >
              GFM Markdown 编辑
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchPreview()}
              className={`rounded px-2.5 py-1 text-xs font-medium ${
                activeTab === "preview"
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "text-neutral-600 dark:text-neutral-400"
              }`}
            >
              安全渲染预览
            </button>
          </div>
          {uploadedAssetIds.length > 0 ? (
            <span className="text-[11px] text-neutral-500">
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
            placeholder="支持 GFM 表格、代码块与安全图片粘贴上传，严禁原始 HTML"
            className="w-full rounded border border-neutral-300 bg-white p-3 font-mono text-xs text-neutral-900 focus:border-neutral-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          />
        ) : (
          <div
            className="hp-markdown min-h-[220px] rounded border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-800 dark:bg-neutral-900"
            dangerouslySetInnerHTML={{ __html: previewHtml ?? "<p>正在加载预览...</p>" }}
          />
        )}

        <ImageUploadZone onUploaded={handleImageUploaded} />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={submitting || nodes.length === 0}
          className="rounded bg-neutral-900 px-5 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          {submitting ? "发布中..." : "发布 Topic"}
        </button>
      </div>
    </form>
  );
}
