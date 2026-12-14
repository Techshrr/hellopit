import { DEFAULT_LOCALE, resolveLocaleOrDefault, type LanguageCode } from "./format";
import { enMessages } from "./messages/en";
import { zhCNMessages, type I18nMessageKey } from "./messages/zh-CN";

const PLACEHOLDER_REGEX = /\{([A-Za-z0-9_]+)\}/g;

export interface I18nValidationResult {
  valid: boolean;
  totalBaseKeys: number;
  enCoveredKeys: number;
  fallbackKeys: string[];
  errors: string[];
}

export function extractPlaceholders(template: string): string[] {
  const names = new Set<string>();
  for (const match of template.matchAll(PLACEHOLDER_REGEX)) {
    if (match[1]) {
      names.add(match[1]);
    }
  }
  return Array.from(names).sort();
}

function interpolateParams(
  template: string,
  params?: Record<string, string | number | boolean>
): string {
  if (!params) {
    return template;
  }
  return template.replace(PLACEHOLDER_REGEX, (full, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    return full;
  });
}

/**
 * 集中翻译函数：
 * - 支持 `zh-CN`（默认）与 `en`（可选）；
 * - 任何 `en` 缺失或空串词条严格回退至 `zh-CN`，绝不暴露未解析 Key。
 */
export function t(
  locale: LanguageCode | string | null | undefined,
  key: I18nMessageKey,
  params?: Record<string, string | number | boolean>
): string {
  const effectiveLocale = resolveLocaleOrDefault(locale);
  let template: string = zhCNMessages[key];

  if (effectiveLocale === "en") {
    const enCandidate = enMessages[key];
    if (typeof enCandidate === "string" && enCandidate.trim().length > 0) {
      template = enCandidate;
    }
  }

  return interpolateParams(template, params);
}

/**
 * 供 CI 与单测复用的词典完整性校验器：
 * 1. 验证 `zh-CN` 基础词典无空值；
 * 2. 验证 `en` 不包含 `zh-CN` 中未定义的幽灵键；
 * 3. 验证所有已提供的 `en` 翻译与 `zh-CN` 原文占位符集合完全一致；
 * 4. 汇报回退至 `zh-CN` 的可选 `en` 键清单（不把缺失 `en` 当错误，但禁止无 `zh-CN` 基础键）。
 */
export function validateI18nCatalogs(
  baseDict: Record<string, string> = zhCNMessages,
  optionalEnDict: Record<string, string | undefined> = enMessages
): I18nValidationResult {
  const errors: string[] = [];
  const fallbackKeys: string[] = [];
  const baseEntries = Object.entries(baseDict);

  if (baseEntries.length === 0) {
    errors.push(`${DEFAULT_LOCALE} 基础词典不能为空`);
  }

  for (const [key, value] of baseEntries) {
    if (typeof value !== "string" || value.trim().length === 0) {
      errors.push(`${DEFAULT_LOCALE} 缺失基础词条或存在空值: ${key}`);
    }
  }

  let enCoveredKeys = 0;
  for (const [key, enVal] of Object.entries(optionalEnDict)) {
    if (!Object.prototype.hasOwnProperty.call(baseDict, key)) {
      errors.push(`en 词典包含未在 ${DEFAULT_LOCALE} 定义的无效键: ${key}`);
      continue;
    }
    if (typeof enVal === "string" && enVal.trim().length > 0) {
      enCoveredKeys += 1;
      const zhPlaceholders = extractPlaceholders(baseDict[key]!);
      const enPlaceholders = extractPlaceholders(enVal);
      if (JSON.stringify(zhPlaceholders) !== JSON.stringify(enPlaceholders)) {
        errors.push(
          `占位符不一致 (${key}): ${DEFAULT_LOCALE}=[${zhPlaceholders.join(", ")}] vs en=[${enPlaceholders.join(", ")}]`
        );
      }
    }
  }

  for (const key of Object.keys(baseDict)) {
    const enVal = optionalEnDict[key];
    if (typeof enVal !== "string" || enVal.trim().length === 0) {
      fallbackKeys.push(key);
    }
  }

  return {
    valid: errors.length === 0,
    totalBaseKeys: baseEntries.length,
    enCoveredKeys,
    fallbackKeys,
    errors,
  };
}
