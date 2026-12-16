import { formatDateTimeCn } from "./labels";

/**
 * 将时间格式化为清晰精准的简体中文相对时间：
 * - 1 分钟内：刚刚
 * - 1 小时内：N 分钟前
 * - 24 小时内：N 小时 M 分钟前（整点省略 0 分钟）
 * - 24 小时及以上：D 天 H 小时 M 分钟前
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
  const parts = [`${days} 天`];
  if (remHours > 0) parts.push(`${remHours} 小时`);
  if (remMinutes > 0) parts.push(`${remMinutes} 分钟`);
  return `${parts.join(" ")}前`;
}

/**
 * 返回适合鼠标悬停 title 属性展示的精确日期时间文案。
 */
export function formatExactTimeTitleCn(input: string | Date): string {
  return formatDateTimeCn(input);
}
