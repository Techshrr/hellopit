"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, FormField, Input, toast } from "@/components/ui";
import { t, type LanguageCode } from "@/shared/i18n";

const COMMON_TIME_ZONES = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "America/Los_Angeles",
  "America/New_York",
] as const;

export interface SettingsLocalePreferencesPanelProps {
  initialLocale: LanguageCode;
  initialTimeZone: string;
  initialCountryCode: string | null;
}

export function SettingsLocalePreferencesPanel({
  initialTimeZone,
  initialCountryCode,
}: SettingsLocalePreferencesPanelProps) {
  const router = useRouter();
  const locale: LanguageCode = "zh-CN";
  const [timeZone, setTimeZone] = useState(initialTimeZone);
  const [countryCode, setCountryCode] = useState(initialCountryCode ?? "");
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/v1/auth/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          timeZone: timeZone.trim(),
          residenceCountryCode: countryCode.trim() ? countryCode.trim().toUpperCase() : null,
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

      const savedMsg = t(locale, "preferences.savedMessage");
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
    <Card id="locale-preferences" className="p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-[var(--hp-text-primary)]">时区与地区偏好</h2>
        <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
          管理您的常用时区与居住国家/地区声明；当前版本界面统一采用简体中文展示。
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label={t(locale, "preferences.timeZoneLabel")}>
          <Input
            type="text"
            size="md"
            list="hellopit-iana-timezones"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
            data-testid="preferences-timezone-input"
            className="text-xs"
          />
          <datalist id="hellopit-iana-timezones">
            {COMMON_TIME_ZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </FormField>

        <FormField
          label={t(locale, "preferences.countryLabel")}
          description="申报居住国家/地区（ISO 3166-1 两位代码），与请求 IP 及商家注册地相互独立；未获开放地区默认拒绝商家入驻。"
        >
          <Input
            type="text"
            size="md"
            maxLength={2}
            placeholder="CN"
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
            data-testid="preferences-country-input"
            className="text-xs uppercase"
          />
        </FormField>

        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" size="md" loading={saving} data-testid="preferences-save-button">
            {saving ? t(locale, "preferences.saving") : t(locale, "preferences.saveButton")}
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
