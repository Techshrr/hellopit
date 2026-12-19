import { formatDateTimeCn } from "./labels";

const DEFAULT_FALLBACK_TIMEZONE = "Asia/Shanghai";

/**
 * 将时间格式化为严格精确到分钟的简体中文相对时间：
 * - 不足 1 分钟：刚刚
 * - 不足 1 小时：N 分钟前
 * - 不足 24 小时：H 小时 M 分钟前（整点省略 0 分钟）
 * - 超过 24 小时：完整保留天 / 小时 / 分钟精度（如 "1 天 3 小时 48 分钟前"、"7 天 12 小时 26 分钟前"）
 *   当小时为 0 且分钟大于 0 时保留 "0 小时"，避免模糊表达（绝不使用「昨天」「几天前」「约 1 小时前」）。
 */
export function formatRelativeTimeCn(
  input: string | Date,
  nowInput: Date = new Date()
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const diffMs = Math.max(0, nowInput.getTime() - date.getTime());
  const totalMinutes = Math.floor(diffMs / 60_000);

  if (totalMinutes < 1) {
    return "刚刚";
  }
  if (totalMinutes < 60) {
    return `${totalMinutes} 分钟前`;
  }

  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;

  if (totalHours < 24) {
    return remMinutes > 0
      ? `${totalHours} 小时 ${remMinutes} 分钟前`
      : `${totalHours} 小时前`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (remHours === 0 && remMinutes === 0) {
    return `${days} 天前`;
  }
  if (remMinutes === 0) {
    return `${days} 天 ${remHours} 小时前`;
  }
  return `${days} 天 ${remHours} 小时 ${remMinutes} 分钟前`;
}

/**
 * 按指定时区格式化精确绝对日期时间（YYYY-MM-DD HH:mm:ss）。
 * 若传入非法或未指定的时区标识，安全回退至 Asia/Shanghai。
 */
export function formatExactTimeInZoneCn(
  input: string | Date,
  timeZone?: string | null
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const candidateZone = (timeZone ?? "").trim() || DEFAULT_FALLBACK_TIMEZONE;
  const formatWithZone = (zone: string) => {
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);

    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((p) => p.type === type)?.value ?? "";
    const rawHour = get("hour");
    const hour = rawHour === "24" ? "00" : rawHour;
    return `${get("year")}-${get("month")}-${get("day")} ${hour}:${get("minute")}:${get("second")}`;
  };

  try {
    return formatWithZone(candidateZone);
  } catch {
    try {
      return formatWithZone(DEFAULT_FALLBACK_TIMEZONE);
    } catch {
      return formatDateTimeCn(date);
    }
  }
}

/**
 * 返回适合鼠标悬停 title 属性展示的精确日期时间文案。
 */
export function formatExactTimeTitleCn(
  input: string | Date,
  timeZone?: string | null
): string {
  return formatExactTimeInZoneCn(input, timeZone);
}
