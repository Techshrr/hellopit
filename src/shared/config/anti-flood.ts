import { z } from "zod";

export const ANTI_FLOOD_POLICY_CONFIG_KEY = "anti_flood.policy" as const;

export const antiFloodPolicySchema = z.object({
  enabled: z.boolean(),
  triggerWords: z
    .array(z.string().trim().min(1).max(32))
    .min(0)
    .max(200),
  baseCooldownSeconds: z.number().int().min(30).max(604_800),
  escalationMultiplier: z.number().min(1).max(10),
  maxCooldownSeconds: z.number().int().min(30).max(2_592_000),
  exemptNodeSlugs: z
    .array(z.string().trim().min(1).max(80))
    .max(200),
  exemptMinTrustLevel: z.number().int().min(0).max(7).nullable(),
});

export type AntiFloodPolicyConfig = z.infer<typeof antiFloodPolicySchema>;

export const DEFAULT_ANTI_FLOOD_POLICY: AntiFloodPolicyConfig = {
  enabled: true,
  triggerWords: ["哦", "呵呵", "沙发", "前排", "顶", "已阅", "路过", "666"],
  baseCooldownSeconds: 3600,
  escalationMultiplier: 2,
  maxCooldownSeconds: 86_400,
  exemptNodeSlugs: [],
  exemptMinTrustLevel: null,
};

/**
 * 归一化用于词级防灌水比对的文本：
 * - 转小写
 * - 移除零宽字符、空白字符与常见中英文标点符号
 * 仅用于整句匹配，避免误伤包含触发词的正常长回复。
 */
export function normalizeAntiFloodText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/**
 * 若整条回复归一化后完全匹配任一触发词，则返回命中的原始触发词，否则返回 null。
 */
export function matchAntiFloodTriggerWord(
  bodyMarkdown: string,
  triggerWords: readonly string[]
): string | null {
  const normalizedBody = normalizeAntiFloodText(bodyMarkdown);
  if (!normalizedBody) {
    return null;
  }
  for (const word of triggerWords) {
    const normalizedWord = normalizeAntiFloodText(word);
    if (normalizedWord && normalizedBody === normalizedWord) {
      return word;
    }
  }
  return null;
}

/**
 * 根据 24 小时内的累犯次数计算递增冷却时长（不超过上限）。
 */
export function computeAntiFloodCooldownSeconds(
  strikeCount: number,
  policy: Pick<
    AntiFloodPolicyConfig,
    "baseCooldownSeconds" | "escalationMultiplier" | "maxCooldownSeconds"
  >
): number {
  const safeStrikes = Math.max(1, Math.floor(strikeCount));
  const raw =
    policy.baseCooldownSeconds *
    Math.pow(policy.escalationMultiplier, safeStrikes - 1);
  return Math.min(
    Math.max(policy.baseCooldownSeconds, policy.maxCooldownSeconds),
    Math.round(raw)
  );
}

/**
 * 将冷却秒数格式化为自然的简体中文时长提示。
 */
export function formatCooldownDurationCn(seconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(seconds));
  if (safeSeconds < 60) {
    return `${safeSeconds} 秒`;
  }
  const totalMinutes = Math.ceil(safeSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} 分钟`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (minutes === 0) {
    return `${hours} 小时`;
  }
  return `${hours} 小时 ${minutes} 分钟`;
}

/**
 * 合并数据库配置与默认值，确保缺省字段回退到安全默认。
 */
export function resolveEffectiveAntiFloodPolicy(
  raw: Partial<AntiFloodPolicyConfig> | null | undefined
): AntiFloodPolicyConfig {
  if (!raw || typeof raw !== "object") {
    return DEFAULT_ANTI_FLOOD_POLICY;
  }
  const candidate = {
    enabled:
      typeof raw.enabled === "boolean"
        ? raw.enabled
        : DEFAULT_ANTI_FLOOD_POLICY.enabled,
    triggerWords: Array.isArray(raw.triggerWords)
      ? raw.triggerWords
      : DEFAULT_ANTI_FLOOD_POLICY.triggerWords,
    baseCooldownSeconds:
      typeof raw.baseCooldownSeconds === "number"
        ? raw.baseCooldownSeconds
        : DEFAULT_ANTI_FLOOD_POLICY.baseCooldownSeconds,
    escalationMultiplier:
      typeof raw.escalationMultiplier === "number"
        ? raw.escalationMultiplier
        : DEFAULT_ANTI_FLOOD_POLICY.escalationMultiplier,
    maxCooldownSeconds:
      typeof raw.maxCooldownSeconds === "number"
        ? raw.maxCooldownSeconds
        : DEFAULT_ANTI_FLOOD_POLICY.maxCooldownSeconds,
    exemptNodeSlugs: Array.isArray(raw.exemptNodeSlugs)
      ? raw.exemptNodeSlugs
      : DEFAULT_ANTI_FLOOD_POLICY.exemptNodeSlugs,
    exemptMinTrustLevel:
      raw.exemptMinTrustLevel === null || typeof raw.exemptMinTrustLevel === "number"
        ? raw.exemptMinTrustLevel
        : DEFAULT_ANTI_FLOOD_POLICY.exemptMinTrustLevel,
  };
  const parsed = antiFloodPolicySchema.safeParse(candidate);
  return parsed.success ? parsed.data : DEFAULT_ANTI_FLOOD_POLICY;
}
