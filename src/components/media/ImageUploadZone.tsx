"use client";

import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";

export interface UploadedImageInfo {
  publicId: string;
  url: string;
  width: number;
  height: number;
}

export function ImageUploadZone({
  onUploaded,
}: {
  onUploaded: (asset: UploadedImageInfo) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function uploadFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/v1/media/images", {
        method: "POST",
        body: formData,
      });
      const payload = (await res.json().catch(() => ({}))) as {
        asset?: UploadedImageInfo;
        error?: { message?: string };
      };
      if (!res.ok || !payload.asset) {
        setError(payload.error?.message ?? "图片上传失败，请确认格式与大小限制");
        return;
      }
      onUploaded(payload.asset);
    } catch {
      setError("图片上传网络异常，请稍后重试");
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void uploadFile(file);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          void uploadFile(file);
          return;
        }
      }
    }
  }

  return (
    <div
      onDrop={handleDrop}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onPaste={handlePaste}
      className={`rounded border border-dashed p-3 text-xs transition ${
        dragging
          ? "border-neutral-900 bg-neutral-100 dark:border-neutral-100 dark:bg-neutral-800"
          : "border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800/40"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-neutral-600 dark:text-neutral-400">
          支持拖拽、粘贴截图或点击选择图片（仅 PNG/JPEG/WebP/GIF，服务端自动转码 WebP 并清除 EXIF）
        </span>
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="rounded border border-neutral-300 bg-white px-2.5 py-1 font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200"
        >
          {uploading ? "上传处理中..." : "上传图片"}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            void uploadFile(file);
            e.target.value = "";
          }
        }}
      />

      {error ? (
        <p role="alert" className="mt-2 text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
