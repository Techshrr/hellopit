"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type {
  MerchantMemberView,
  MerchantSummaryView,
} from "@/modules/merchant";
import { formatMerchantRole } from "@/shared/copy/labels";

export interface MerchantManageClientProps {
  merchant: MerchantSummaryView;
  initialMembers: MerchantMemberView[];
  initialInviteToken?: string | null;
  initialTransferToken?: string | null;
}

export function MerchantManageClient({
  merchant,
  initialMembers,
  initialInviteToken,
  initialTransferToken,
}: MerchantManageClientProps) {
  const router = useRouter();
  const [members, setMembers] = useState<MerchantMemberView[]>(initialMembers);
  const [displayName, setDisplayName] = useState(merchant.displayName);
  const [bio, setBio] = useState(merchant.bio);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"trade_manager" | "editor">("trade_manager");
  const [inviteToken, setInviteToken] = useState(initialInviteToken ?? "");
  const [transferTargetId, setTransferTargetId] = useState("");
  const [transferToken, setTransferToken] = useState(initialTransferToken ?? "");
  const [appSummaryNote, setAppSummaryNote] = useState("");
  const [evidenceBase64, setEvidenceBase64] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isOwner = merchant.viewerRole === "owner";
  const canEditProfile = isOwner || merchant.viewerRole === "editor";

  async function refreshMembers() {
    const res = await fetch(
      `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members`
    );
    if (res.ok) {
      const data = (await res.json()) as { members: MerchantMemberView[] };
      setMembers(data.members);
    }
  }

  return (
    <div className="space-y-6 text-xs">
      {notice ? (
        <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      {canEditProfile ? (
        <section className="space-y-2 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4">
          <h2 className="text-sm font-semibold text-[var(--hp-text)]">公开展示资料（所有者 / 资料编辑）</h2>
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              setNotice(null);
              setError(null);
              setBusy(true);
              try {
                const res = await fetch(
                  `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}`,
                  {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ displayName, bio }),
                  }
                );
                const data = (await res.json().catch(() => ({}))) as {
                  ok?: boolean;
                  error?: { message?: string };
                };
                if (!res.ok || !data.ok) {
                  setError(data.error?.message ?? "更新公开资料失败");
                  return;
                }
                setNotice("公开展示资料已更新");
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-2"
          >
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-neutral-900 px-3 py-1 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              保存资料
            </button>
          </form>
        </section>
      ) : null}

      {isOwner ? (
        <section className="space-y-2 rounded border border-neutral-200 p-4 dark:border-neutral-800">
          <h2 className="text-sm font-semibold">商家主体认证工作流（Owner）</h2>
          <p className="text-[11px] text-neutral-500">
            认证材料严格加密存放于独立私有存储空间；通过核验仅代表主体审核状态，不自动提升账户 Trust Level。
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setNotice(null);
                setError(null);
                try {
                  const res = await fetch(
                    `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/applications/submit`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ summaryNote: appSummaryNote.trim() }),
                    }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    application?: { publicId: string; status: string };
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) setError(data.error?.message ?? "提交认证申请失败");
                  else setNotice(`已提交商家认证申请：${data.application?.publicId}`);
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded bg-neutral-900 px-3 py-1.5 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              提交 / 重新提交认证申请
            </button>
            <button
              type="button"
              disabled={busy || merchant.operatingStatus === "withdrawn"}
              onClick={async () => {
                setBusy(true);
                setNotice(null);
                setError(null);
                try {
                  const res = await fetch(
                    `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/withdraw`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ reason: "商家 Owner 主动退出认证" }),
                    }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) setError(data.error?.message ?? "退出失败");
                  else {
                    setNotice("商家已主动退出认证");
                    router.refresh();
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="rounded border border-red-300 px-3 py-1.5 text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
            >
              主动退出商家资格
            </button>
          </div>
          <input
            type="text"
            placeholder="认证申请说明或补充材料备注"
            value={appSummaryNote}
            onChange={(e) => setAppSummaryNote(e.target.value)}
            className="w-full rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
          />
          {evidenceBase64 ? null : (
            <input
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setBusy(true);
                try {
                  const fd = new FormData();
                  fd.append("evidenceType", "business_license");
                  fd.append("file", file);
                  const res = await fetch(
                    `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/evidence`,
                    { method: "POST", body: fd }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    evidence?: { publicId: string };
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) setError(data.error?.message ?? "上传认证敏件失败");
                  else {
                    setEvidenceBase64(data.evidence?.publicId ?? "uploaded");
                    setNotice(`私有认证材料已加密上传（编号：${data.evidence?.publicId}）`);
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="block text-[11px]"
            />
          )}
        </section>
      ) : null}

      {merchant.merchantType === "business" ? (
        <section className="space-y-3 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4">
          <h2 className="text-sm font-semibold text-[var(--hp-text)]">企业团队成员与最小权限（所有者 / 交易管理员 / 资料编辑）</h2>
          {isOwner ? (
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                setNotice(null);
                setError(null);
                setBusy(true);
                try {
                  const res = await fetch(
                    `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        invitedEmail: inviteEmail.trim(),
                        role: inviteRole,
                      }),
                    }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    invitationPublicId?: string;
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) {
                    setError(data.error?.message ?? "发送邀请失败");
                    return;
                  }
                  setInviteEmail("");
                  setNotice(`已发送团队邀请（${data.invitationPublicId}）`);
                } finally {
                  setBusy(false);
                }
              }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            >
              <input
                type="email"
                required
                placeholder="成员允许域名邮箱"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as "trade_manager" | "editor")}
                className="rounded border border-neutral-300 bg-white px-2.5 py-1 dark:border-neutral-700 dark:bg-neutral-950"
              >
                <option value="trade_manager">交易管理员（管理交易与意向）</option>
                <option value="editor">资料编辑（仅公开资料，零交易权）</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="hp-btn hp-btn-primary hp-btn-sm"
              >
                邀请成员
              </button>
            </form>
          ) : null}

          <div className="space-y-1">
            {members.map((m) => (
              <div
                key={m.accountId}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--hp-border-soft)] px-2.5 py-1.5"
              >
                <span>
                  @{m.username} ({m.accountPublicId}) · 角色：{formatMerchantRole(m.role)} · 状态：
                  {m.status === "active" ? "有效" : m.status === "revoked" ? "已撤权" : m.status}
                </span>
                {isOwner && m.status === "active" && m.role !== "owner" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await fetch(
                          `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members/${encodeURIComponent(m.accountPublicId)}`,
                          { method: "DELETE" }
                        );
                        await refreshMembers();
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded border border-red-300 px-2 py-0.5 text-[11px] text-red-700 dark:border-red-800 dark:text-red-300"
                  >
                    即时撤权
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-neutral-100 pt-3 sm:grid-cols-2 dark:border-neutral-800">
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                setBusy(true);
                try {
                  const res = await fetch(
                    `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members/accept`,
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ token: inviteToken.trim() }),
                    }
                  );
                  const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    error?: { message?: string };
                  };
                  if (!res.ok || !data.ok) setError(data.error?.message ?? "接受邀请失败");
                  else {
                    setNotice("已接受企业成员邀请");
                    await refreshMembers();
                  }
                } finally {
                  setBusy(false);
                }
              }}
              className="space-y-1.5"
            >
              <div className="font-medium">接受团队邀请 Token</div>
              <input
                type="text"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="inviteToken"
                className="w-full rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
              />
              <button
                type="submit"
                disabled={busy || inviteToken.trim().length < 16}
                className="rounded border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
              >
                接受邀请
              </button>
            </form>

            <div className="space-y-1.5">
              {isOwner ? (
                <form
                  onSubmit={async (e: FormEvent) => {
                    e.preventDefault();
                    setBusy(true);
                    try {
                      const res = await fetch(
                        `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/ownership-transfer`,
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            targetAccountPublicId: transferTargetId.trim(),
                          }),
                        }
                      );
                      const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean;
                        error?: { message?: string };
                      };
                      if (!res.ok || !data.ok) setError(data.error?.message ?? "发起 Owner 转移失败");
                      else setNotice("已发送 Owner 转移邀请邮件");
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="space-y-1.5"
                >
                  <div className="font-medium">发起原子 Owner 转移（需先重认证）</div>
                  <input
                    type="text"
                    placeholder="目标成员 Account Public ID"
                    value={transferTargetId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    className="w-full rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                  />
                  <button
                    type="submit"
                    disabled={busy || !transferTargetId.trim()}
                    className="rounded border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
                  >
                    发起转移
                  </button>
                </form>
              ) : null}

              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const res = await fetch(
                      `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/ownership-transfer/accept`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ token: transferToken.trim() }),
                      }
                    );
                    const data = (await res.json().catch(() => ({}))) as {
                      ok?: boolean;
                      error?: { message?: string };
                    };
                    if (!res.ok || !data.ok) setError(data.error?.message ?? "接收 Owner 失败");
                    else {
                      setNotice("已完成原子 Owner 转移，原 Owner 已同步降级");
                      router.refresh();
                    }
                  } finally {
                    setBusy(false);
                  }
                }}
                className="space-y-1.5"
              >
                <div className="font-medium">确认接收 Owner 转移（需先重认证）</div>
                <input
                  type="text"
                  placeholder="transferToken"
                  value={transferToken}
                  onChange={(e) => setTransferToken(e.target.value)}
                  className="w-full rounded border border-neutral-300 bg-white px-2 py-1 dark:border-neutral-700 dark:bg-neutral-950"
                />
                <button
                  type="submit"
                  disabled={busy || transferToken.trim().length < 16}
                  className="rounded border border-neutral-300 px-2.5 py-1 dark:border-neutral-700"
                >
                  接受 Owner 转移
                </button>
              </form>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
