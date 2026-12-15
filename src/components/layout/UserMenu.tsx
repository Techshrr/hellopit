"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatAccountRole } from "@/shared/copy/labels";

export interface UserMenuProps {
  username: string;
  trustLevel: number;
  role: string;
}

export function UserMenu({ username, trustLevel, role }: UserMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      setOpen(false);
      router.push("/");
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        data-testid="user-menu-trigger"
        className="hp-btn hp-btn-secondary hp-btn-sm shrink-0 sm:max-w-[190px]"
      >
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-800 text-[10px] font-bold text-white dark:bg-slate-200 dark:text-slate-900">
          {username.slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden truncate font-medium sm:inline">{username}</span>
        <span className="hidden rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-600 sm:inline dark:bg-slate-800 dark:text-slate-300">
          TL{trustLevel}
        </span>
        <svg
          className={`h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
          viewBox="0 0 20 20"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-1.5 w-56 origin-top-right rounded-lg border border-[var(--hp-border-strong)] bg-[var(--hp-surface)] py-1.5 text-xs shadow-lg"
        >
          <div className="border-b border-[var(--hp-border)] px-3 py-2">
            <div className="font-semibold text-[var(--hp-text)]">{username}</div>
            <div className="mt-0.5 text-[11px] text-[var(--hp-text-muted)]">
              {formatAccountRole(role)} · 信任等级 TL{trustLevel}
            </div>
          </div>

          <div className="py-1">
            <Link
              href={`/u/${encodeURIComponent(username)}`}
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              个人主页
            </Link>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              个人中心与资料设置
            </Link>
            <Link
              href="/settings#credit-ledger"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              每日签到与积分流水
            </Link>
          </div>

          <div className="border-t border-[var(--hp-border)] py-1">
            <Link
              href="/trade-intents"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              交易意向管理
            </Link>
            <Link
              href="/transactions"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              我的交易记录
            </Link>
            <Link
              href="/merchants/new"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              商家入驻与主体管理
            </Link>
          </div>

          <div className="border-t border-[var(--hp-border)] py-1">
            <Link
              href="/settings/notifications/email"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              邮件通知偏好
            </Link>
            <Link
              href="/moderation/my-reports"
              onClick={() => setOpen(false)}
              role="menuitem"
              className="block px-3 py-1.5 text-[var(--hp-text-secondary)] hover:bg-[var(--hp-surface-hover)] hover:text-[var(--hp-text)]"
            >
              我的举报记录
            </Link>
          </div>

          {role === "moderator" || role === "admin" ? (
            <div className="border-t border-[var(--hp-border)] py-1">
              <Link
                href="/moderation"
                onClick={() => setOpen(false)}
                role="menuitem"
                className="block px-3 py-1.5 font-medium text-[var(--hp-accent-text)] hover:bg-[var(--hp-surface-hover)]"
              >
                社区治理工作台
              </Link>
              {role === "admin" ? (
                <Link
                  href="/admin"
                  onClick={() => setOpen(false)}
                  role="menuitem"
                  className="block px-3 py-1.5 font-medium text-[var(--hp-accent-text)] hover:bg-[var(--hp-surface-hover)]"
                >
                  进入独立管理后台
                </Link>
              ) : null}
            </div>
          ) : null}

          <div className="border-t border-[var(--hp-border)] pt-1">
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              role="menuitem"
              className="block w-full px-3 py-1.5 text-left font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
            >
              {loggingOut ? "退出中..." : "退出登录"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
