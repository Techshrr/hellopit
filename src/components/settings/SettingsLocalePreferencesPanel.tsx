"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Info } from "lucide-react";
import { Alert, Button, Card, Combobox, FormField, toast } from "@/components/ui";
import { CHINESE_COUNTRY_OPTIONS, CHINESE_TIMEZONE_OPTIONS } from "@/shared/copy/locale-selectors";
import { t, type LanguageCode } from "@/shared/i18n";

export interface SettingsLocalePreferencesPanelProps {
  initialLocale: LanguageCode;
  initialTimeZone: string;
  initialCountryCode: string | null;
}

const NONE_COUNTRY_VALUE = "__UNSET__";

/**
 * 「地区与时间」设置面板：
 * 使用可搜索中文时区选择器与中文国家/地区选择器，禁止向用户暴露 IANA/ISO 缩写术语。
 */
export function SettingsLocalePreferencesPanel({
  initialTimeZone,
  initialCountryCode,
}: SettingsLocalePreferencesPanelProps) {
  const router = useRouter();
  const locale: LanguageCode = "zh-CN";
  const [timeZone, setTimeZone] = useState(initialTimeZone || "Asia/Shanghai");
  const [countryCode, setCountryCode] = useState(initialCountryCode?.toUpperCase() || NONE_COUNTRY_VALUE);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timeZoneOptions = useMemo(() => {
    const base = [...CHINESE_TIMEZONE_OPTIONS];
    if (timeZone && !base.some((item) => item.value === timeZone)) {
      base.unshift({ value: timeZone, label: `当前时区（${timeZone}）` });
    }
    return base;
  }, [timeZone]);

  const countryOptions = useMemo(() => {
    const base = [
      { value: NONE_COUNTRY_VALUE, label: "暂不填写", description: "不指定居住国家或地区" },
      ...CHINESE_COUNTRY_OPTIONS,
    ];
    if (
      countryCode &&
      countryCode !== NONE_COUNTRY_VALUE &&
      !base.some((item) => item.value === countryCode)
    ) {
      base.push({ value: countryCode, label: `其他地区（${countryCode}）` });
    }
    return base;
  }, [countryCode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const normalizedCountry =
        countryCode && countryCode !== NONE_COUNTRY_VALUE ? countryCode.trim().toUpperCase() : null;

      const res = await fetch("/api/v1/auth/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          timeZone: timeZone.trim(),
          residenceCountryCode: normalizedCountry,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !data.ok) {
        setErrorMessage(data.error?.message ?? t(locale, "preferences.saveError"));
        return;
      }

      const savedMsg = "地区与时间设置已保存";
      setStatusMessage(savedMsg);
      toast.success(savedMsg);
      router.refresh();
    } catch {
      setErrorMessage(t(locale, "preferences.saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="p-5">
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            label="显示时区"
            htmlFor="settings-timezone-combobox"
            description="用于帖子发布时间、签到日界线及通知记录的本地时间换算。"
          >
            <Combobox
              id="settings-timezone-combobox"
              dataTestId="preferences-timezone-input"
              options={timeZoneOptions}
              value={timeZone}
              onValueChange={setTimeZone}
              placeholder="选择所在时区"
              searchPlaceholder="搜索城市或时区名称..."
              emptyText="未找到匹配的时区"
            />
          </FormField>

          <FormField
            label="常驻国家或地区"
            htmlFor="settings-country-combobox"
            description="用于匹配本地合规服务与商家入驻资格，与当前网络地址相互独立。"
          >
            <Combobox
              id="settings-country-combobox"
              dataTestId="preferences-country-input"
              options={countryOptions}
              value={countryCode}
              onValueChange={setCountryCode}
              placeholder="选择国家或地区"
              searchPlaceholder="输入中文名或缩写搜索..."
              emptyText="未找到匹配的地区"
            />
          </FormField>
        </div>

        <p className="flex items-center gap-1.5 text-xs text-[var(--hp-text-muted)]">
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>当前社区界面统一使用简体中文，确保所有讨论、交易与规则描述保持一致体验。</span>
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="md" loading={saving} data-testid="preferences-save-button">
            {saving ? "保存中…" : "保存偏好设置"}
          </Button>
          {statusMessage ? (
            <Alert variant="success" className="py-1.5 text-xs">
              {statusMessage}
            </Alert>
          ) : null}
          {errorMessage ? (
            <Alert variant="error" className="py-1.5 text-xs">
              {errorMessage}
            </Alert>
          ) : null}
        </div>
      </form>
    </Card>
  );
}
