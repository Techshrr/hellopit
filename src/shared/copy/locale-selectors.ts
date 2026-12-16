/**
 * 可搜索的简体中文国家/地区与时区数据字典。
 * 前端向用户展示完整中文描述与城市/地区名，提交与持久化仍严格使用标准 ISO 3166-1 / IANA 标识符。
 */

export interface SelectorOptionItem {
  value: string;
  label: string;
  description?: string;
}

export const CHINESE_TIMEZONE_OPTIONS: readonly SelectorOptionItem[] = [
  { value: "Asia/Shanghai", label: "北京时间 / 中国标准时间", description: "UTC+08:00 · 北京、上海、广州、成都" },
  { value: "Asia/Hong_Kong", label: "中国香港时间", description: "UTC+08:00 · 香港" },
  { value: "Asia/Taipei", label: "中国台北时间", description: "UTC+08:00 · 台北" },
  { value: "Asia/Macau", label: "中国澳门时间", description: "UTC+08:00 · 澳门" },
  { value: "Asia/Singapore", label: "新加坡标准时间", description: "UTC+08:00 · 新加坡" },
  { value: "Asia/Tokyo", label: "日本标准时间", description: "UTC+09:00 · 东京、大阪" },
  { value: "Asia/Seoul", label: "韩国标准时间", description: "UTC+09:00 · 首尔" },
  { value: "Asia/Bangkok", label: "中南半岛时间", description: "UTC+07:00 · 曼谷、河内、雅加达" },
  { value: "Asia/Kuala_Lumpur", label: "马来西亚时间", description: "UTC+08:00 · 吉隆坡" },
  { value: "Asia/Manila", label: "菲律宾时间", description: "UTC+08:00 · 马尼拉" },
  { value: "Asia/Ho_Chi_Minh", label: "越南胡志明时间", description: "UTC+07:00 · 胡志明市" },
  { value: "Asia/Kolkata", label: "印度标准时间", description: "UTC+05:30 · 新德里、孟买" },
  { value: "Asia/Dubai", label: "阿联酋海湾时间", description: "UTC+04:00 · 迪拜" },
  { value: "Europe/London", label: "英国格林威治 / 夏令时", description: "UTC+00:00 · 伦敦" },
  { value: "Europe/Berlin", label: "中欧时间（德国）", description: "UTC+01:00 · 柏林、法兰克福" },
  { value: "Europe/Paris", label: "中欧时间（法国）", description: "UTC+01:00 · 巴黎" },
  { value: "Europe/Amsterdam", label: "中欧时间（荷兰）", description: "UTC+01:00 · 阿姆斯特丹" },
  { value: "Europe/Zurich", label: "中欧时间（瑞士）", description: "UTC+01:00 · 苏黎世" },
  { value: "Europe/Moscow", label: "莫斯科标准时间", description: "UTC+03:00 · 莫斯科" },
  { value: "America/Los_Angeles", label: "美国太平洋时间", description: "UTC-08:00 · 洛杉矶、旧金山、西雅图" },
  { value: "America/Denver", label: "美国山地时间", description: "UTC-07:00 · 丹佛、凤凰城" },
  { value: "America/Chicago", label: "美国中部时间", description: "UTC-06:00 · 芝加哥、达拉斯" },
  { value: "America/New_York", label: "美国东部时间", description: "UTC-05:00 · 纽约、波士顿、华盛顿" },
  { value: "America/Toronto", label: "加拿大东部时间", description: "UTC-05:00 · 多伦多、蒙特利尔" },
  { value: "America/Vancouver", label: "加拿大太平洋时间", description: "UTC-08:00 · 温哥华" },
  { value: "America/Sao_Paulo", label: "巴西利亚时间", description: "UTC-03:00 · 圣保罗" },
  { value: "Australia/Sydney", label: "澳大利亚东部时间", description: "UTC+10:00 · 悉尼、墨尔本" },
  { value: "Australia/Perth", label: "澳大利亚西部时间", description: "UTC+08:00 · 珀斯" },
  { value: "Pacific/Auckland", label: "新西兰标准时间", description: "UTC+12:00 · 奥克兰" },
  { value: "UTC", label: "协调世界时（国际基准）", description: "UTC+00:00 · 通用国际标准时间" },
];

export const CHINESE_COUNTRY_OPTIONS: readonly SelectorOptionItem[] = [
  { value: "CN", label: "中国大陆", description: "China · CN" },
  { value: "HK", label: "中国香港", description: "Hong Kong · HK" },
  { value: "MO", label: "中国澳门", description: "Macao · MO" },
  { value: "TW", label: "中国台湾", description: "Taiwan · TW" },
  { value: "SG", label: "新加坡", description: "Singapore · SG" },
  { value: "JP", label: "日本", description: "Japan · JP" },
  { value: "KR", label: "韩国", description: "South Korea · KR" },
  { value: "MY", label: "马来西亚", description: "Malaysia · MY" },
  { value: "TH", label: "泰国", description: "Thailand · TH" },
  { value: "VN", label: "越南", description: "Vietnam · VN" },
  { value: "PH", label: "菲律宾", description: "Philippines · PH" },
  { value: "ID", label: "印度尼西亚", description: "Indonesia · ID" },
  { value: "IN", label: "印度", description: "India · IN" },
  { value: "AE", label: "阿联酋", description: "United Arab Emirates · AE" },
  { value: "US", label: "美国", description: "United States · US" },
  { value: "CA", label: "加拿大", description: "Canada · CA" },
  { value: "GB", label: "英国", description: "United Kingdom · GB" },
  { value: "DE", label: "德国", description: "Germany · DE" },
  { value: "FR", label: "法国", description: "France · FR" },
  { value: "NL", label: "荷兰", description: "Netherlands · NL" },
  { value: "CH", label: "瑞士", description: "Switzerland · CH" },
  { value: "SE", label: "瑞典", description: "Sweden · SE" },
  { value: "NO", label: "挪威", description: "Norway · NO" },
  { value: "FI", label: "芬兰", description: "Finland · FI" },
  { value: "IE", label: "爱尔兰", description: "Ireland · IE" },
  { value: "ES", label: "西班牙", description: "Spain · ES" },
  { value: "IT", label: "意大利", description: "Italy · IT" },
  { value: "PL", label: "波兰", description: "Poland · PL" },
  { value: "RU", label: "俄罗斯", description: "Russia · RU" },
  { value: "AU", label: "澳大利亚", description: "Australia · AU" },
  { value: "NZ", label: "新西兰", description: "New Zealand · NZ" },
  { value: "BR", label: "巴西", description: "Brazil · BR" },
  { value: "MX", label: "墨西哥", description: "Mexico · MX" },
  { value: "ZA", label: "南非", description: "South Africa · ZA" },
  { value: "TR", label: "土耳其", description: "Turkey · TR" },
];

export function formatCountryNameCn(code: string | null | undefined): string {
  if (!code) return "未设置";
  const upper = code.trim().toUpperCase();
  const matched = CHINESE_COUNTRY_OPTIONS.find((c) => c.value === upper);
  return matched ? `${matched.label} (${matched.value})` : upper;
}

export function formatTimeZoneNameCn(tz: string | null | undefined): string {
  if (!tz) return "未设置";
  const trimmed = tz.trim();
  const matched = CHINESE_TIMEZONE_OPTIONS.find((t) => t.value === trimmed);
  return matched ? matched.label : trimmed;
}
