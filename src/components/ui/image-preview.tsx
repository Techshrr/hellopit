"use client";

import * as React from "react";
import { Maximize2 } from "lucide-react";
import { cn } from "@/design-system";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

export interface ImagePreviewProps {
  src: string;
  alt: string;
  caption?: string;
  className?: string;
  thumbnailClassName?: string;
}

/**
 * 图片预览组件：支持缩略展示与点击灯箱大图预览。
 */
export function ImagePreview({
  src,
  alt,
  caption,
  className,
  thumbnailClassName,
}: ImagePreviewProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`放大查看图片：${alt}`}
        className="group relative overflow-hidden rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] focus-visible:outline-2 focus-visible:outline-[var(--hp-focus)] cursor-zoom-in"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          className={cn("block max-h-72 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.01]", thumbnailClassName)}
        />
        <span className="pointer-events-none absolute bottom-2 right-2 inline-flex h-6 w-6 items-center justify-center rounded-[var(--hp-radius-sm)] bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </button>
      {caption ? <span className="text-xs text-[var(--hp-text-muted)]">{caption}</span> : null}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl border-[var(--hp-border)] bg-[var(--hp-surface-elevated)] p-3">
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <div className="flex max-h-[82vh] items-center justify-center overflow-auto rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={alt} className="max-h-[76vh] w-auto object-contain" />
          </div>
          {caption ? <p className="mt-2 text-center text-xs text-[var(--hp-text-muted)]">{caption}</p> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
