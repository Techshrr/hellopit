"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { LanguageCode } from "@/shared/i18n";

export interface LocaleToggleProps {
  currentLocale: LanguageCode;
  suggestedLocale?: LanguageCode | null;
}

export function LocaleToggle({ currentLocale, suggestedLocale }: LocaleToggleProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);

  const nextLocale: LanguageCode = currentLocale === "zh-CN" ? "en" : "zh-CN";
  const buttonText = nextLocale === "en" ? "EN" : "中文";
  const titleHint =
    suggestedLocale === "en" && currentLocale === "zh-CN"
      ? "Switch to English (en)"
      : currentLocale === "zh-CN"
        ? "切换为 English"
        : "切换为简体中文";

  async function handleToggle() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/locale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: nextLocale }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={submitting}
      data-testid="locale-toggle"
      aria-label={titleHint}
      title={titleHint}
      className="inline-flex h-8 items-center rounded border border-neutral-300 bg-white px-2 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
    >
      {buttonText}
    </button>
  );
}
