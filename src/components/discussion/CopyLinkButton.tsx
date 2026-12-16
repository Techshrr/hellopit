"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { Button, toast } from "@/components/ui";

export function CopyLinkButton() {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success("帖子链接已复制");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("复制失败，请手动复制地址栏链接");
    }
  }

  return (
    <Button type="button" variant="outline" size="xs" onClick={() => void handleCopy()}>
      {copied ? (
        <Check className="h-3.5 w-3.5 text-[var(--hp-success-fg)]" aria-hidden="true" />
      ) : (
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>{copied ? "已复制链接" : "复制链接"}</span>
    </Button>
  );
}
