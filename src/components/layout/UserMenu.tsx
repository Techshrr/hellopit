"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ChevronDown,
  Handshake,
  LayoutDashboard,
  LogOut,
  ReceiptText,
  Settings,
  Shield,
  ShieldAlert,
  Store,
  User,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui";
import { formatAccountRole, formatTrustLevelBadge, formatTrustLevelLabel } from "@/shared/copy/labels";

export interface UserMenuProps {
  username: string;
  trustLevel: number;
  role: string;
  avatarUrl?: string | null;
}

export function UserMenu({ username, trustLevel, role, avatarUrl }: UserMenuProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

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
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="user-menu-trigger"
          className="shrink-0 px-1.5 sm:max-w-[170px] sm:px-2.5 lg:max-w-[200px]"
        >
          <Avatar name={username} src={avatarUrl} size="xs" />
          <span className="hidden truncate font-medium sm:inline">{username}</span>
          <Badge variant="subtle" className="hidden sm:inline-flex tabular-nums">
            {formatTrustLevelBadge(trustLevel)}
          </Badge>
          <ChevronDown
            className="h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)]"
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="text-[13px] font-semibold text-[var(--hp-text-primary)]">{username}</div>
          <div className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
            {formatAccountRole(role)} · {formatTrustLevelLabel(trustLevel)}
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href={`/u/${encodeURIComponent(username)}`} className="no-underline">
              <User className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>个人主页（公开）</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/center" className="no-underline">
              <LayoutDashboard className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>个人中心</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings" className="no-underline">
              <Settings className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>账号设置</span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href="/trade-intents" className="no-underline">
              <Handshake className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>交易意向</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/transactions" className="no-underline">
              <ReceiptText className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>交易记录</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/merchants/new" className="no-underline">
              <Store className="h-3.5 w-3.5 text-[var(--hp-text-muted)]" aria-hidden="true" />
              <span>商家中心</span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        {role === "moderator" || role === "admin" ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link href="/moderation" className="font-medium text-[var(--hp-accent)] no-underline">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>社区治理工作台</span>
                </Link>
              </DropdownMenuItem>
              {role === "admin" ? (
                <DropdownMenuItem asChild>
                  <Link href="/admin" className="font-medium text-[var(--hp-accent)] no-underline">
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>管理后台</span>
                  </Link>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
          </>
        ) : null}

        <DropdownMenuSeparator />

        <DropdownMenuItem
          destructive
          disabled={loggingOut}
          onSelect={(event) => {
            event.preventDefault();
            void handleLogout();
          }}
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{loggingOut ? "退出中..." : "退出登录"}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
