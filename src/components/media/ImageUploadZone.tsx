"use client";

import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { ImagePlus } from "lucide-react";
import { Alert, Button, toast } from "@/components/ui";
import { cn } from "@/design-system";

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
        const msg = payload.error?.message ?? "图片上传失败，请确认格式与大小限制";
        setError(msg);
        toast.error(msg);
        return;
      }
      toast.success("图片已上传并转码插入");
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
      className={cn(
        "rounded-[var(--hp-radius-md)] border border-dashed p-3 text-xs transition-colors",
        dragging
          ? "border-[var(--hp-accent)] bg-[var(--hp-accent-soft)]/50"
          : "border-[var(--hp-border-strong)] bg-[var(--hp-surface-sunken)]/70"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[var(--hp-text-muted)]">
          支持拖拽、粘贴截图或点击选择图片（仅 PNG/JPEG/WebP/GIF，服务端自动转码 WebP 并清除 EXIF）
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          loading={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{uploading ? "上传处理中..." : "上传图片"}</span>
        </Button>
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
        <Alert variant="error" className="mt-2 text-xs">
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
