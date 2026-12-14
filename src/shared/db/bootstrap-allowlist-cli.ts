import { bootstrapEmailDomainAllowlist } from "@/modules/identity";
import { createDatabase, createPool } from "./index";
import { createLogger } from "../logger";
import { closeSharedRedis, getRedis } from "../redis";

const logger = createLogger("db-bootstrap-allowlist");

function readFlag(args: string[], flagName: string): string | null {
  const prefix = `--${flagName}=`;
  const inline = args.find((a) => a.startsWith(prefix));
  if (inline) {
    return inline.slice(prefix.length).trim();
  }
  const idx = args.indexOf(`--${flagName}`);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1]!.trim();
  }
  return null;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const domainsRaw = readFlag(args, "domains") ?? process.env.BOOTSTRAP_ALLOWLIST_DOMAINS ?? "";
  const actorLabel = readFlag(args, "actor") ?? process.env.BOOTSTRAP_ALLOWLIST_ACTOR ?? "";
  const reason = readFlag(args, "reason") ?? process.env.BOOTSTRAP_ALLOWLIST_REASON ?? "";

  const domains = domainsRaw
    .split(",")
    .map((d) => d.trim())
    .filter(Boolean);

  if (domains.length === 0 || !actorLabel || !reason) {
    console.error(
      "EMERGENCY RECOVERY TOOL ONLY (常规安装请在系统安装后由首位管理员登录 /admin 后台配置白名单)\n" +
        "Usage: pnpm db:bootstrap-allowlist --domains \"example.com,corp.example\" --actor \"ops-user\" --reason \"incident-id\""
    );
    process.exit(1);
  }

  logger.warn("Executing emergency email domain allowlist recovery CLI", {
    actorLabel,
    reason,
    domainCount: domains.length,
  });

  const pool = createPool();
  const db = createDatabase(pool);
  const redis = getRedis();

  try {
    const result = await bootstrapEmailDomainAllowlist(
      { db, redis },
      {
        domains,
        actorLabel,
        reason,
        source: "bootstrap_cli",
      }
    );
    logger.info("Bootstrapped centralized email domain allowlist", {
      count: result.addedOrUpdated.length,
      domains: result.addedOrUpdated,
      actorLabel,
    });
  } finally {
    await closeSharedRedis().catch(() => undefined);
    await pool.end();
  }
}

main().catch((error) => {
  logger.error("Failed to bootstrap email domain allowlist", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
