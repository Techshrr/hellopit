"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, FormField, Input, NativeSelect, Textarea, toast } from "@/components/ui";
import type { MerchantSummaryView, MerchantType } from "@/modules/merchant";

export function NewMerchantClient() {
  const router = useRouter();
  const [merchantType, setMerchantType] = useState<MerchantType>("business");
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [bio, setBio] = useState("");
  const [regCountry, setRegCountry] = useState("CN");
  const [identityDocType, setIdentityDocType] = useState("national_id");
  const [identityNumber, setIdentityNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/v1/merchants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchantType,
          displayName: displayName.trim(),
          slug: slug.trim().toLowerCase(),
          bio: bio.trim(),
          registrationCountryCode: regCountry.trim().toUpperCase(),
          ...(merchantType === "individual"
            ? {
                identityCountryCode: regCountry.trim().toUpperCase(),
                identityDocType,
                identityNumber: identityNumber.trim(),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        merchant?: MerchantSummaryView;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok || !data.merchant) {
        const msg = data.error?.message ?? "创建商家主体草稿失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      toast.success("商家主体草稿创建成功");
      router.push(`/merchants/${encodeURIComponent(data.merchant.slug)}/manage`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-xs">
      {error ? (
        <Alert variant="error" className="text-xs">
          {error}
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="商家主体类型" htmlFor="merchant-type" required>
          <NativeSelect
            id="merchant-type"
            selectSize="sm"
            value={merchantType}
            onChange={(e) => setMerchantType(e.target.value as MerchantType)}
          >
            <option value="business">企业商家</option>
            <option value="individual">个人商家</option>
          </NativeSelect>
        </FormField>

        <FormField label="注册 / 核验国家代码（ISO 2 位）" htmlFor="merchant-reg-country" required>
          <Input
            id="merchant-reg-country"
            type="text"
            size="sm"
            maxLength={2}
            required
            value={regCountry}
            onChange={(e) => setRegCountry(e.target.value.toUpperCase())}
            className="uppercase"
          />
        </FormField>

        <FormField label="商家展示名称" htmlFor="merchant-display-name" required>
          <Input
            id="merchant-display-name"
            type="text"
            size="sm"
            required
            placeholder="例如：极客云基础设施服务商"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </FormField>

        <FormField label="主页路径 Slug（3–63 位小写字母/数字/连字符）" htmlFor="merchant-slug" required>
          <Input
            id="merchant-slug"
            type="text"
            size="sm"
            required
            placeholder="geek-cloud-host"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            className="font-mono"
          />
        </FormField>
      </div>

      {merchantType === "individual" ? (
        <Card variant="sunken" className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
          <FormField label="证件类型" htmlFor="merchant-doc-type" required>
            <NativeSelect
              id="merchant-doc-type"
              selectSize="sm"
              value={identityDocType}
              onChange={(e) => setIdentityDocType(e.target.value)}
            >
              <option value="national_id">居民身份证 / National ID</option>
              <option value="passport">护照 / Passport</option>
              <option value="drivers_license">驾照 / Driver License</option>
            </NativeSelect>
          </FormField>

          <FormField label="证件号（仅单向 HMAC 去重，绝不落盘明文）" htmlFor="merchant-doc-number" required>
            <Input
              id="merchant-doc-number"
              type="text"
              size="sm"
              required
              value={identityNumber}
              onChange={(e) => setIdentityNumber(e.target.value)}
            />
          </FormField>
        </Card>
      ) : null}

      <FormField label="公开简介" htmlFor="merchant-bio">
        <Textarea
          id="merchant-bio"
          rows={3}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="介绍主营业务、服务 SLA 或适用区域"
        />
      </FormField>

      <Button type="submit" size="md" loading={busy}>
        {busy ? "创建中..." : "创建商家主体草稿"}
      </Button>
    </form>
  );
}
