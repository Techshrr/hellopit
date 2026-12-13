import { z } from "zod";
import { getSystemConfig } from "@/shared/config/system-config-store";
import type { Database } from "@/shared/db";

export const CREDIT_POLICY_CONFIG_KEY = "engagement.credit_policy" as const;

export const creditPolicySchema = z.object({
  checkinPoints: z.number().int().nonnegative(),
  topicUpvotePoints: z.number().int().nonnegative(),
  replyUpvotePoints: z.number().int().nonnegative(),
  dailyCreditCap: z.number().int().nonnegative(),
  mutualUpvoteCooldownMinutes: z.number().int().nonnegative(),
});

export type CreditPolicyConfig = z.infer<typeof creditPolicySchema>;

/**
 * 从数据库配置表加载 Credit 策略；严禁在代码中硬编码未批准的默认值。
 */
export async function loadCreditPolicy(
  db: Pick<Database, "select">,
  override?: CreditPolicyConfig | null
): Promise<CreditPolicyConfig | null> {
  if (override !== undefined) {
    return override ? creditPolicySchema.parse(override) : null;
  }
  const raw = await getSystemConfig<unknown>(db, CREDIT_POLICY_CONFIG_KEY);
  if (!raw) {
    return null;
  }
  const parsed = creditPolicySchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
