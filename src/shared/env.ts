import { z } from "zod";

const optionalBooleanFromEnv = z
  .enum(["true", "false"])
  .optional()
  .transform((val) => (val === undefined ? undefined : val === "true"));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://hellopit:hellopit@localhost:5432/hellopit"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  MIGRATION_LOCK_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(300_000)
    .default(10_000),

  // 认证与会话配置
  AUTH_COOKIE_NAME: z.string().min(1).default("hellopit_session"),
  AUTH_COOKIE_SECURE: optionalBooleanFromEnv,
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  EMAIL_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),

  // Turnstile 人机校验适配器配置（未配置密钥时默认走测试/本地 Fake 适配器）
  TURNSTILE_MODE: z.enum(["fake", "cloudflare"]).default("fake"),
  TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),

  // GitHub OAuth 适配器配置（支持 fake / github 切换）
  GITHUB_OAUTH_MODE: z.enum(["fake", "github"]).default("fake"),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  GITHUB_OAUTH_BASE_URL: z.string().url().default("https://github.com"),
  GITHUB_API_BASE_URL: z.string().url().default("https://api.github.com"),

  // Google OAuth 2.0 / OIDC 适配器配置（支持 fake / google 切换）
  GOOGLE_OAUTH_MODE: z.enum(["fake", "google"]).default("fake"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_OAUTH_AUTH_URL: z.string().url().default("https://accounts.google.com/o/oauth2/v2/auth"),
  GOOGLE_OAUTH_TOKEN_URL: z.string().url().default("https://oauth2.googleapis.com/token"),
  GOOGLE_OAUTH_USERINFO_URL: z.string().url().default("https://openidconnect.googleapis.com/v1/userinfo"),
  GOOGLE_OAUTH_JWKS_URL: z.string().url().default("https://www.googleapis.com/oauth2/v3/certs"),

  // 邮件适配器配置（支持 fake / http / smtp 可插拔切换）
  MAIL_TRANSPORT: z.enum(["fake", "http", "smtp"]).default("fake"),
  MAIL_FROM: z.string().default("HelloPit <noreply@hellopit.local>"),
  MAIL_EHLO_DOMAIN: z.string().trim().min(1).optional(),
  MAIL_HTTP_ENDPOINT: z.string().url().optional(),
  MAIL_HTTP_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: optionalBooleanFromEnv,

  // 媒体存储与图片处理安全基线配置
  MEDIA_STORAGE_MODE: z.enum(["fake", "s3"]).default("fake"),
  MEDIA_PUBLIC_BASE_URL: z.string().url().default("https://cdn.hellopit.invalid"),
  MEDIA_MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),
  MEDIA_MAX_DIMENSION: z.coerce.number().int().positive().default(4096),
  MEDIA_ORPHAN_TTL_HOURS: z.coerce.number().int().positive().default(24),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: optionalBooleanFromEnv,

  // TL0 讨论防刷可配置门槛（不硬编码未批准业务阈值）
  TL0_TOPIC_LIMIT_PER_WINDOW: z.coerce.number().int().positive().default(5),
  TL0_TOPIC_WINDOW_SECONDS: z.coerce.number().int().positive().default(3600),
  TL0_ALLOW_EXTERNAL_LINKS: optionalBooleanFromEnv,
  REPLY_SELF_BUMP_COOLDOWN_MINUTES: z.coerce.number().int().nonnegative().default(10),
  REPLY_PAGE_SIZE: z.coerce.number().int().positive().max(100).default(50),

  // 站内搜索 PostgreSQL 全文分词配置（默认 simple，可平滑切换 zhparser / pg_jieba 等扩展）
  SEARCH_PG_TS_CONFIG: z
    .string()
    .regex(/^[a-z0-9_]+$/i, "无效的 PostgreSQL 分词配置名称")
    .default("simple"),

  // V2 商家身份 HMAC 密钥多版本与限额可配置项（生产环境须显式注入独立 KMS 派生密钥）
  MERCHANT_IDENTITY_HMAC_KEY_VERSION: z.coerce.number().int().min(1).max(10).default(1),
  MERCHANT_IDENTITY_HMAC_KEY_V1: z
    .string()
    .min(16)
    .default("hellopit-dev-merchant-hmac-key-v1-do-not-use-in-prod"),
  MERCHANT_IDENTITY_HMAC_KEY_V2: z.string().min(16).optional(),
  MERCHANT_MAX_BUSINESS_PER_ACCOUNT: z.coerce.number().int().positive().max(100).default(10),
  PRIVACY_EXPORT_TTL_HOURS: z.coerce.number().int().positive().max(720).default(72),

  // V2 商家认证私有敏件独立加密与有效期配置（不锁死固定业务阈值，支持部署配置）
  MERCHANT_EVIDENCE_ENCRYPTION_KEY: z
    .string()
    .min(16)
    .default("hellopit-dev-evidence-aes256-key-do-not-use-in-prod"),
  MERCHANT_EVIDENCE_S3_BUCKET: z.string().optional(),
  MERCHANT_VERIFICATION_VALIDITY_DAYS: z.coerce.number().int().positive().max(1825).default(365),
  MERCHANT_EXPIRING_REMINDER_DAYS: z.coerce.number().int().positive().max(90).default(14),
  MERCHANT_EVIDENCE_RETENTION_DAYS: z.coerce.number().int().positive().max(3650).default(90),

  // V2 商家双轨发帖独立反滥用频控配置（绝不套用个人 TL0 限流）
  MERCHANT_NEW_AGE_HOURS: z.coerce.number().int().positive().max(2160).default(168),
  MERCHANT_NEW_TOPIC_LIMIT_PER_WINDOW: z.coerce.number().int().positive().max(1000).default(5),
  MERCHANT_TOPIC_LIMIT_PER_WINDOW: z.coerce.number().int().positive().max(1000).default(20),
  MERCHANT_TOPIC_WINDOW_SECONDS: z.coerce.number().int().positive().max(86400).default(3600),
  MERCHANT_OPERATOR_TOPIC_LIMIT_PER_WINDOW: z.coerce.number().int().positive().max(1000).default(15),

  // V2 轻量交易意向与交易生命周期可配置参数（不硬编码业务常量，支持部署按需调整）
  TRADE_INTENT_EXPIRY_HOURS: z.coerce.number().int().positive().max(720).default(72),
  TRADE_INTENT_DECLINE_COOLDOWN_MINUTES: z.coerce.number().int().positive().max(10080).default(60),
  TRADE_INTENT_DAILY_LIMIT_PER_PARTY: z.coerce.number().int().positive().max(500).default(30),
  TRADE_COMPLETION_CONFIRM_HOURS: z.coerce.number().int().positive().max(720).default(72),
  TRADE_INACTIVITY_EXPIRE_DAYS: z.coerce.number().int().positive().max(365).default(30),
  TRADE_PROGRESS_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().max(200).default(10),
  TRADE_REVIEW_WINDOW_DAYS: z.coerce.number().int().positive().max(365).default(14),
  TRADE_REVIEW_REPEAT_WINDOW_DAYS: z.coerce.number().int().positive().max(365).default(30),

  // RC 在线更新中心只读配置（绝对禁止在此注入私钥或公式口令）
  UPDATE_MANIFEST_URL: z.string().url().optional(),
  UPDATE_TRUSTED_KEY_ID: z.string().trim().min(1).default("official-ed25519-v1"),
  UPDATE_TRUSTED_PUBLIC_KEY_PEM: z.string().optional(),
  UPDATE_MIN_DISK_FREE_MB: z.coerce.number().int().positive().max(102400).default(512),
  UPDATE_BACKUP_DIR: z.string().trim().min(1).default("/tmp/hellopit-backups"),
  UPDATE_ARTIFACTS_DIR: z.string().trim().min(1).default("/tmp/hellopit-updates"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(source);
}

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = parseEnv();
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}

export const DEV_DEFAULT_HMAC_KEY_V1 = "hellopit-dev-merchant-hmac-key-v1-do-not-use-in-prod";
export const DEV_DEFAULT_EVIDENCE_KEY = "hellopit-dev-evidence-aes256-key-do-not-use-in-prod";

/**
 * 检查关键加密/去重密钥是否已脱离源码默认占位值（部署门禁与 `/api/health` 诊断共用）。
 */
export function areProductionSecretsHardened(env: AppEnv = getEnv()): boolean {
  return (
    env.MERCHANT_IDENTITY_HMAC_KEY_V1 !== DEV_DEFAULT_HMAC_KEY_V1 &&
    env.MERCHANT_EVIDENCE_ENCRYPTION_KEY !== DEV_DEFAULT_EVIDENCE_KEY
  );
}
