"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Skeleton } from "@/components/ui";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      language?: string;
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: (code?: string) => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${TURNSTILE_SCRIPT_SRC}"]`
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Turnstile script load failed")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Cloudflare Turnstile script failed to load"));
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export interface TurnstileWidgetProps {
  siteKey: string;
  resetKey: number;
  onVerify: (token: string) => void;
  onExpire: () => void;
  onError?: () => void;
}

export function TurnstileWidget({
  siteKey,
  resetKey,
  onVerify,
  onExpire,
  onError,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onVerifyRef = useRef(onVerify);
  const onExpireRef = useRef(onExpire);
  const onErrorRef = useRef(onError);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [reloadSeq, setReloadSeq] = useState(0);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onExpireRef.current = onExpire;
    onErrorRef.current = onError;
  }, [onVerify, onExpire, onError]);

  useEffect(() => {
    let active = true;
    const timeoutId = window.setTimeout(() => {
      if (active) {
        setStatus((prev) => (prev === "loading" ? "error" : prev));
      }
    }, 8000);

    void ensureTurnstileScript()
      .then(() => {
        if (!active || !containerRef.current || !window.turnstile) return;
        window.clearTimeout(timeoutId);
        setStatus("ready");
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {
            // ignore
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "auto",
          language: "zh-cn",
          callback: (token) => onVerifyRef.current(token),
          "expired-callback": () => onExpireRef.current(),
          "error-callback": () => {
            onExpireRef.current();
            onErrorRef.current?.();
          },
        });
      })
      .catch(() => {
        window.clearTimeout(timeoutId);
        if (active) {
          setStatus("error");
        }
      });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, reloadSeq]);

  useEffect(() => {
    if (resetKey > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore
      }
    }
  }, [resetKey]);

  return (
    <div className="space-y-2" id="reg-turnstile-widget">
      {status === "loading" ? (
        <div
          aria-live="polite"
          className="flex h-[65px] items-center justify-between rounded-[var(--hp-radius-md)] border border-[var(--hp-border)] bg-[var(--hp-surface-sunken)] px-3.5 text-xs text-[var(--hp-text-muted)]"
        >
          <span>正在加载人机安全验证组件…</span>
          <Skeleton className="h-5 w-20" />
        </div>
      ) : null}

      <div
        ref={containerRef}
        data-testid="turnstile-widget"
        className={status === "ready" ? "min-h-[65px] flex items-center" : "sr-only"}
      />

      {status === "error" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--hp-radius-md)] border border-[var(--hp-warning-border)] bg-[var(--hp-warning-bg)] px-3 py-2.5 text-xs text-[var(--hp-warning-fg)]">
          <span>人机安全验证组件加载较慢或网络受限，请重试。</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              scriptPromise = null;
              setStatus("loading");
              setReloadSeq((prev) => prev + 1);
            }}
          >
            重新加载
          </Button>
        </div>
      ) : null}
    </div>
  );
}
