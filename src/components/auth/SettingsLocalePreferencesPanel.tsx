"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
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

      setStatusMessage(t(locale, "preferences.savedMessage"));
      router.refresh();
    } catch {
      setErrorMessage(t(locale, "preferences.saveError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      id="locale-preferences"
      className="space-y-3 rounded-md border border-[var(--hp-border)] bg-[var(--hp-surface)] p-4"
    >
      <div>
        <h2 className="text-sm font-semibold text-[var(--hp-text)]">
          时区与地区偏好
        </h2>
        <p className="mt-0.5 text-xs text-[var(--hp-text-muted)]">
          管理您的常用时区与居住国家/地区声明；当前版本界面统一采用简体中文展示。
        </p>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="font-medium text-[var(--hp-text)]">
            {t(locale, "preferences.timeZoneLabel")}
          </span>
          <input
            type="text"
            list="hellopit-iana-timezones"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
            data-testid="preferences-timezone-input"
            className="hp-input mt-1 h-9 w-full px-2.5 text-xs"
          />
          <datalist id="hellopit-iana-timezones">
            {COMMON_TIME_ZONES.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
        </label>

        <label className="block text-xs">
          <span className="font-medium text-[var(--hp-text)]">
            {t(locale, "preferences.countryLabel")}
          </span>
          <input
            type="text"
            maxLength={2}
            placeholder="CN"
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
            data-testid="preferences-country-input"
            className="hp-input mt-1 h-9 w-full px-2.5 text-xs uppercase"
          />
          <span className="mt-1 block text-[11px] text-[var(--hp-text-muted)]">
            申报居住国家/地区（ISO 3166-1 两位代码），与请求 IP 及商家注册地相互独立；未获开放地区默认拒绝商家入驻。
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={saving}
            data-testid="preferences-save-button"
            className="hp-btn hp-btn-primary hp-btn-md"
          >
            {saving ? t(locale, "preferences.saving") : t(locale, "preferences.saveButton")}
          </button>
          {statusMessage ? (
            <span className="text-xs text-emerald-700 dark:text-emerald-400">
              {statusMessage}
            </span>
          ) : null}
          {errorMessage ? (
            <span className="text-xs text-red-600 dark:text-red-400">{errorMessage}</span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
