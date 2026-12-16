"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import {
  useRealtimeStream,
  type IncomingStreamEvent,
} from "@/components/realtime/useRealtimeStream";
import { MerchantMemberRoleBadge } from "@/components/business";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  List,
  ListItem,
  NativeSelect,
  Textarea,
  toast,
} from "@/components/ui";
import type { MerchantMemberView, MerchantSummaryView } from "@/modules/merchant";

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

  const [withdrawConfirmOpen, setWithdrawConfirmOpen] = useState(false);
  const [revokeMemberTarget, setRevokeMemberTarget] = useState<MerchantMemberView | null>(null);
  const [showTokenTools, setShowTokenTools] = useState(
    Boolean(initialInviteToken || initialTransferToken)
  );

  const isOwner = merchant.viewerRole === "owner";
  const canEditProfile = isOwner || merchant.viewerRole === "editor";
  const transferableMembers = members.filter(
    (m) => m.status === "active" && m.role !== "owner"
  );

  const refreshMembers = useCallback(async () => {
    const res = await fetch(`/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members`, {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { members: MerchantMemberView[] };
      setMembers(data.members);
    }
  }, [merchant.publicId]);

  const handleMerchantRealtime = useCallback(
    (evt: IncomingStreamEvent) => {
      if (evt.kind !== "merchant.updated" || !("payload" in evt)) return;
      const payload = evt.payload as Record<string, unknown>;
      if (
        payload.merchantPublicId &&
        payload.merchantPublicId !== merchant.publicId
      ) {
        return;
      }
      void refreshMembers();
      if (
        payload.action === "application_reviewed" ||
        payload.action === "operating_status_changed" ||
        payload.action === "ownership_transferred" ||
        payload.action === "withdrawn"
      ) {
        router.refresh();
      }
    },
    [merchant.publicId, refreshMembers, router]
  );

  useRealtimeStream({
    url: "/api/v1/notifications/stream",
    eventKinds: ["merchant.updated"],
    onEvent: handleMerchantRealtime,
    onFallbackPoll: refreshMembers,
  });

  async function executeWithdraw() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/withdraw`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "商家所有者主动退出认证" }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        const msg = data.error?.message ?? "退出失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      setWithdrawConfirmOpen(false);
      setNotice("商家已主动退出认证");
      toast.success("已主动退出商家资格");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function executeRevokeMember(member: MerchantMemberView) {
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/merchants/${encodeURIComponent(merchant.publicId)}/members/${encodeURIComponent(member.accountPublicId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        toast.error("撤销成员授权失败");
        return;
      }
      setRevokeMemberTarget(null);
      toast.success(`已即时撤销 @${member.username} 的授权`);
      await refreshMembers();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {notice ? (
        <Alert variant="success" className="text-xs">
          {notice}
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      {canEditProfile ? (
        <Card>
          <CardHeader>
            <CardTitle>公开展示资料（所有者 / 资料编辑员）</CardTitle>
          </CardHeader>
          <CardContent>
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
                  toast.success("公开展示资料已更新");
                  router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
              className="space-y-3"
            >
              <FormField label="商家展示名称" required>
                <Input
                  type="text"
                  size="sm"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </FormField>
              <FormField label="公开简介">
                <Textarea rows={2} value={bio} onChange={(e) => setBio(e.target.value)} />
              </FormField>
              <Button type="submit" size="sm" loading={busy}>
                保存资料
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {isOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>商家主体认证</CardTitle>
            <CardDescription>
              认证材料仅用于人工审核，加密保存且不对外公开；通过认证仅代表核验了主体信息，不自动提升个人账号信任等级。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] p-3.5">
              <div className="font-medium text-[var(--hp-text-primary)]">
                第 1 步：上传认证材料（营业执照或个人证件，支持 PNG / JPEG / PDF）
              </div>
              {evidenceBase64 ? (
                <Alert variant="success" className="text-xs">
                  已成功上传认证材料（凭据编号：{evidenceBase64}），可继续提交审核。
                </Alert>
              ) : (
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
                      if (!res.ok || !data.ok) {
                        setError(data.error?.message ?? "上传认证材料失败");
                      } else {
                        setEvidenceBase64(data.evidence?.publicId ?? "uploaded");
                        setNotice(`认证材料已加密上传（凭据编号：${data.evidence?.publicId}）`);
                        toast.success("认证材料已上传");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="block w-full text-xs text-[var(--hp-text-secondary)]"
                />
              )}
            </div>

            <div className="space-y-2.5">
              <div className="font-medium text-[var(--hp-text-primary)]">
                第 2 步：填写补充说明并提交审核
              </div>
              <Input
                type="text"
                size="sm"
                placeholder="填写主体说明、业务背景或补充材料备注"
                value={appSummaryNote}
                onChange={(e) => setAppSummaryNote(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                loading={busy}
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
                    if (!res.ok || !data.ok) {
                      setError(data.error?.message ?? "提交认证申请失败");
                    } else {
                      const msg = `已提交商家认证申请（编号：${data.application?.publicId}）`;
                      setNotice(msg);
                      toast.success("认证申请已提交");
                    }
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                提交 / 重新提交认证申请
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {merchant.merchantType === "business" ? (
        <Card>
          <CardHeader>
            <CardTitle>企业团队成员管理</CardTitle>
            <CardDescription>
              按职责分配权限：交易管理员可处理交易与意向；资料编辑员仅可维护公开主页信息。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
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
                    const msg = `已发送团队邀请（${data.invitationPublicId}）`;
                    setNotice(msg);
                    toast.success("团队邀请已发送");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="grid grid-cols-1 gap-2 sm:grid-cols-3"
              >
                <Input
                  type="email"
                  size="sm"
                  required
                  placeholder="输入成员邮箱地址"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <NativeSelect
                  selectSize="sm"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as "trade_manager" | "editor")}
                >
                  <option value="trade_manager">交易管理员（管理交易与意向）</option>
                  <option value="editor">资料编辑员（仅维护公开资料）</option>
                </NativeSelect>
                <Button type="submit" size="sm" loading={busy}>
                  发送团队邀请
                </Button>
              </form>
            ) : null}

            <List className="divide-y divide-[var(--hp-divider)] border-y border-[var(--hp-divider)]">
              {members.map((m) => (
                <ListItem key={m.accountId} className="flex flex-wrap items-center justify-between gap-2 px-0 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--hp-text-primary)]">@{m.username}</span>
                    <MerchantMemberRoleBadge role={m.role} />
                    <Badge variant={m.status === "active" ? "success" : "neutral"}>
                      {m.status === "active" ? "有效" : m.status === "revoked" ? "已撤权" : m.status}
                    </Badge>
                  </div>
                  {isOwner && m.status === "active" && m.role !== "owner" ? (
                    <Button
                      type="button"
                      variant="destructive"
                      size="xs"
                      disabled={busy}
                      onClick={() => setRevokeMemberTarget(m)}
                    >
                      撤销权限
                    </Button>
                  ) : null}
                </ListItem>
              ))}
            </List>

            <div className="space-y-3 border-t border-[var(--hp-divider)] pt-3">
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
                      if (!res.ok || !data.ok) {
                        setError(data.error?.message ?? "发起所有者转移失败");
                      } else {
                        setNotice("已发送所有者转移邀请邮件");
                        toast.success("已发送所有者转移邀请");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="flex flex-wrap items-end gap-2"
                >
                  <FormField
                    label="转移企业主体所有权（需在账号设置完成安全重验证）"
                    className="min-w-[220px] flex-1"
                  >
                    <NativeSelect
                      selectSize="sm"
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      disabled={transferableMembers.length === 0}
                    >
                      <option value="">
                        {transferableMembers.length === 0
                          ? "暂无可接收转移的团队成员，请先邀请成员加入"
                          : "选择接收所有权的成员"}
                      </option>
                      {transferableMembers.map((m) => (
                        <option key={m.accountId} value={m.accountPublicId}>
                          @{m.username}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={busy || !transferTargetId.trim()}
                  >
                    发起转移
                  </Button>
                </form>
              ) : null}

              <div>
                <button
                  type="button"
                  onClick={() => setShowTokenTools((prev) => !prev)}
                  className="text-xs font-medium text-[var(--hp-accent-fg)] hover:underline"
                >
                  {showTokenTools ? "收起邀请与转移令牌工具" : "我有团队邀请或所有权转移令牌"}
                </button>
              </div>

              {showTokenTools ? (
                <div className="grid grid-cols-1 gap-4 rounded-[var(--hp-radius-md)] bg-[var(--hp-surface-sunken)] p-3.5 sm:grid-cols-2">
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
                          toast.success("已加入企业商家团队");
                          await refreshMembers();
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <div className="font-medium text-[var(--hp-text-primary)]">接受团队邀请</div>
                    <Input
                      type="text"
                      size="sm"
                      value={inviteToken}
                      onChange={(e) => setInviteToken(e.target.value)}
                      placeholder="粘贴邮箱收到的邀请令牌"
                      className="font-mono"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={busy || inviteToken.trim().length < 16}
                    >
                      接受邀请
                    </Button>
                  </form>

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
                        if (!res.ok || !data.ok) {
                          setError(data.error?.message ?? "接收所有权失败");
                        } else {
                          setNotice("已完成所有权转移，原所有者已同步转为普通成员");
                          toast.success("已完成所有权转移");
                          router.refresh();
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="space-y-2"
                  >
                    <div className="font-medium text-[var(--hp-text-primary)]">
                      确认接收所有权转移（需先完成重验证）
                    </div>
                    <Input
                      type="text"
                      size="sm"
                      placeholder="粘贴转移授权令牌"
                      value={transferToken}
                      onChange={(e) => setTransferToken(e.target.value)}
                      className="font-mono"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={busy || transferToken.trim().length < 16}
                    >
                      接受所有权转移
                    </Button>
                  </form>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {isOwner ? (
        <Card className="border-[var(--hp-error-fg)]/25">
          <CardHeader>
            <CardTitle className="text-[var(--hp-error-fg)]">危险操作</CardTitle>
            <CardDescription>
              退出后将立即停用商家通道并关闭进行中的公开交易帖，存量已记录交易仍保留可查。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy || merchant.operatingStatus === "withdrawn"}
              onClick={() => setWithdrawConfirmOpen(true)}
            >
              {merchant.operatingStatus === "withdrawn" ? "已退出商家资格" : "主动退出商家资格"}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={withdrawConfirmOpen}
        onOpenChange={setWithdrawConfirmOpen}
        title="确认主动退出商家认证"
        description="退出后将立即禁止使用商家通道发布新交易，并自动关闭进行中的公开交易帖（存量正式交易记录不受影响）。"
        confirmText="确认退出"
        destructive
        loading={busy}
        onConfirm={executeWithdraw}
      />

      <ConfirmDialog
        open={revokeMemberTarget !== null}
        onOpenChange={(next) => !next && setRevokeMemberTarget(null)}
        title={`确认撤销成员 @${revokeMemberTarget?.username ?? ""} 授权`}
        description="撤销后该成员立即失去对应企业商家的管理及交易操作权限，历史操作审计记录永久保留。"
        confirmText="确认撤权"
        destructive
        loading={busy}
        onConfirm={() => (revokeMemberTarget ? executeRevokeMember(revokeMemberTarget) : undefined)}
      />
    </div>
  );
}
