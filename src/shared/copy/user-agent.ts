export interface ParsedUserAgentSummary {
  deviceLabel: string;
  osLabel: string;
  browserLabel: string;
  displayText: string;
}

/**
 * 将原始浏览器 User-Agent 字符串转换为对普通用户友好的中文设备、系统与浏览器描述。
 */
export function parseUserAgentSummary(userAgent: string | null | undefined): ParsedUserAgentSummary {
  const ua = (userAgent ?? "").trim();
  if (!ua) {
    return {
      deviceLabel: "未知设备",
      osLabel: "未知系统",
      browserLabel: "未知浏览器",
      displayText: "未知浏览器设备",
    };
  }

  let deviceLabel = "桌面电脑";
  let osLabel = "未知系统";

  if (/iPhone/i.test(ua)) {
    deviceLabel = "iPhone 手机";
    const m = /OS (\d+[_\d]*)/i.exec(ua);
    osLabel = m?.[1] ? `iOS ${m[1].replace(/_/g, ".")}` : "iOS";
  } else if (/iPad/i.test(ua)) {
    deviceLabel = "iPad 平板";
    const m = /OS (\d+[_\d]*)/i.exec(ua);
    osLabel = m?.[1] ? `iPadOS ${m[1].replace(/_/g, ".")}` : "iPadOS";
  } else if (/Android/i.test(ua)) {
    deviceLabel = /Mobile/i.test(ua) ? "Android 手机" : "Android 平板";
    const m = /Android ([0-9.]+)/i.exec(ua);
    osLabel = m?.[1] ? `Android ${m[1]}` : "Android";
  } else if (/Windows NT 10\.0|Windows NT 11\.0/i.test(ua)) {
    osLabel = "Windows 10/11";
  } else if (/Windows NT/i.test(ua)) {
    osLabel = "Windows";
  } else if (/Mac OS X ([0-9_]+)/i.test(ua)) {
    const m = /Mac OS X ([0-9_]+)/i.exec(ua);
    osLabel = m?.[1] ? `macOS ${m[1].replace(/_/g, ".")}` : "macOS";
  } else if (/Macintosh/i.test(ua)) {
    osLabel = "macOS";
  } else if (/Linux|X11/i.test(ua)) {
    osLabel = "Linux";
  }

  let browserLabel = "浏览器";
  const edge = /Edg(?:A|iOS)?\/(\d+)/i.exec(ua);
  const chrome = /(?:Chrome|CriOS)\/(\d+)/i.exec(ua);
  const firefox = /(?:Firefox|FxiOS)\/(\d+)/i.exec(ua);
  const safari = /Version\/(\d+(?:\.\d+)?).*Safari/i.exec(ua);

  if (edge) {
    browserLabel = `Microsoft Edge ${edge[1]}`;
  } else if (/OPR\/(\d+)/i.test(ua)) {
    const op = /OPR\/(\d+)/i.exec(ua);
    browserLabel = `Opera ${op?.[1] ?? ""}`.trim();
  } else if (chrome && !/Chromium/i.test(ua)) {
    browserLabel = `Chrome ${chrome[1]}`;
  } else if (firefox) {
    browserLabel = `Firefox ${firefox[1]}`;
  } else if (safari) {
    browserLabel = `Safari ${safari[1]}`;
  } else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) {
    browserLabel = "Safari";
  } else if (/MicroMessenger/i.test(ua)) {
    browserLabel = "微信内置浏览器";
  } else if (/curl\//i.test(ua)) {
    deviceLabel = "命令行工具";
    browserLabel = "HTTP 客户端";
  }

  return {
    deviceLabel,
    osLabel,
    browserLabel,
    displayText: `${deviceLabel} · ${osLabel} · ${browserLabel}`,
  };
}
