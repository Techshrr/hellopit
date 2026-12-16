"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, FormField, Input, NativeSelect, Textarea, toast } from "@/components/ui";
import type { MerchantSummaryView, MerchantType } from "@/modules/merchant";

const COMMON_COUNTRIES = [
  { code: "CN", label: "中国大陆 (CN)" },
  { code: "HK", label: "中国香港 (HK)" },
  { code: "MO", label: "中国澳门 (MO)" },
  { code: "TW", label: "中国台湾 (TW)" },
  { code: "SG", label: "新加坡 (SG)" },
  { code: "JP", label: "日本 (JP)" },
  { code: "US", label: "美国 (US)" },
  { code: "GB", label: "英国 (GB)" },
  { code: "DE", label: "德国 (DE)" },
];

export function NewMerchantClient() {
  const router = useRouter();
  const [merchantType, setMerchantType] = useState<MerchantType>("business");
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [bio, setBio] = useState("");
  const [regCountryPreset, setRegCountryPreset] = useState("CN");
  const [regCountryCustom, setRegCountryCustom] = useState("");
  const [identityDocType, setIdentityDocType] = useState("national_id");
  const [identityNumber, setIdentityNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const effectiveCountryCode = (
    regCountryPreset === "OTHER" ? regCountryCustom : regCountryPreset
  )
    .trim()
    .toUpperCase();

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
          registrationCountryCode: effectiveCountryCode,
          ...(merchantType === "individual"
            ? {
                identityCountryCode: effectiveCountryCode,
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
        const msg = data.error?.message ?? "创建商家主页失败";
        setError(msg);
        toast.error(msg);
        return;
      }
      toast.success("商家主页已创建，请继续上传认证材料");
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

        <FormField label="注册 / 所在地国家或地区" htmlFor="merchant-reg-country" required>
          <div className="space-y-2">
            <NativeSelect
              id="merchant-reg-country"
              selectSize="sm"
              value={regCountryPreset}
              onChange={(e) => setRegCountryPreset(e.target.value)}
            >
              {COMMON_COUNTRIES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
              <option value="OTHER">其他国家或地区（手动填写两位代码）</option>
            </NativeSelect>
            {regCountryPreset === "OTHER" ? (
              <Input
                type="text"
                size="sm"
                maxLength={2}
                required
                placeholder="例如：FR / CA"
                value={regCountryCustom}
                onChange={(e) => setRegCountryCustom(e.target.value.toUpperCase())}
                className="font-mono uppercase"
              />
            ) : null}
          </div>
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

        <FormField
          label="主页个性网址（3–63 位小写字母、数字或短横线）"
          htmlFor="merchant-slug"
          description={`主页访问路径：/merchants/${slug.trim() || "geek-cloud-host"}`}
          required
        >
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
              <option value="national_id">居民身份证</option>
              <option value="passport">护照</option>
              <option value="drivers_license">驾驶证</option>
            </NativeSelect>
          </FormField>

          <FormField
            label="证件号码"
            htmlFor="merchant-doc-number"
            description="仅用于唯一性核验，加密保存且不公开展示"
            required
          >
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
          placeholder="介绍主营业务、服务承诺或适用区域"
        />
      </FormField>

      <Button type="submit" size="md" loading={busy}>
        {busy ? "创建中..." : "创建商家主页并继续认证"}
      </Button>
    </form>
  );
}
