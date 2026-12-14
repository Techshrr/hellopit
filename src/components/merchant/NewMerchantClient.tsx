"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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
        setError(data.error?.message ?? "创建商家主体草稿失败");
        return;
      }
      router.push(`/merchants/${encodeURIComponent(data.merchant.slug)}/manage`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-xs">
      {error ? (
        <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="font-medium">商家主体类型</span>
          <select
            value={merchantType}
            onChange={(e) => setMerchantType(e.target.value as MerchantType)}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
          >
            <option value="business">企业商家（Business Merchant）</option>
            <option value="individual">个人商家（Individual Merchant）</option>
          </select>
        </label>

        <label className="block">
          <span className="font-medium">注册 / 核验国家代码（ISO 2 位）</span>
          <input
            type="text"
            maxLength={2}
            required
            value={regCountry}
            onChange={(e) => setRegCountry(e.target.value.toUpperCase())}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 uppercase dark:border-neutral-700 dark:bg-neutral-950"
          />
        </label>

        <label className="block">
          <span className="font-medium">商家展示名称</span>
          <input
            type="text"
            required
            placeholder="例如：极客云基础设施服务商"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
          />
        </label>

        <label className="block">
          <span className="font-medium">主页路径 Slug（3–63 位小写字母/数字/连字符）</span>
          <input
            type="text"
            required
            placeholder="geek-cloud-host"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 font-mono dark:border-neutral-700 dark:bg-neutral-950"
          />
        </label>
      </div>

      {merchantType === "individual" ? (
        <div className="grid grid-cols-1 gap-3 rounded border border-neutral-200 p-3 sm:grid-cols-2 dark:border-neutral-800">
          <label className="block">
            <span className="font-medium">证件类型</span>
            <select
              value={identityDocType}
              onChange={(e) => setIdentityDocType(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            >
              <option value="national_id">居民身份证 / National ID</option>
              <option value="passport">护照 / Passport</option>
              <option value="drivers_license">驾照 / Driver License</option>
            </select>
          </label>
          <label className="block">
            <span className="font-medium">证件号（仅单向 HMAC 去重，绝不落盘明文）</span>
            <input
              type="text"
              required
              value={identityNumber}
              onChange={(e) => setIdentityNumber(e.target.value)}
              className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
            />
          </label>
        </div>
      ) : null}

      <label className="block">
        <span className="font-medium">公开简介</span>
        <textarea
          rows={3}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          className="mt-1 w-full rounded border border-neutral-300 bg-white px-2.5 py-1.5 dark:border-neutral-700 dark:bg-neutral-950"
        />
      </label>

      <button
        type="submit"
        disabled={busy}
        className="rounded bg-neutral-900 px-4 py-1.5 font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900"
      >
        {busy ? "创建中..." : "创建商家主体草稿"}
      </button>
    </form>
  );
}
