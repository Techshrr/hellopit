import { issueSetupBootstrapToken } from "@/modules/identity";
import { createDatabase, createPool } from "./index";
import { createLogger } from "../logger";

const logger = createLogger("db-init-setup-token");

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
  const issuedBy = readFlag(args, "actor") ?? process.env.SETUP_ISSUED_BY ?? "ops-cli";
  const ttlRaw = readFlag(args, "ttl-minutes");
  const ttlMinutes = ttlRaw ? Number(ttlRaw) : 60;

  const pool = createPool();
  const db = createDatabase(pool);

  try {
    const res = await issueSetupBootstrapToken(db, {
      issuedBy,
      ttlMinutes: Number.isFinite(ttlMinutes) ? ttlMinutes : 60,
    });

    // 明文一次性初始化凭证仅向运维控制台标准输出展示一次，绝不写入数据库或长期日志。
    console.log("========================================");
    console.log("HelloPit 首位 Super Admin 一次性初始化凭证已签发");
    console.log(`凭证编号: ${res.publicId}`);
    console.log(`签发操作人: ${res.issuedBy}`);
    console.log(`过期时间 (UTC): ${res.expiresAt}`);
    console.log(`一次性初始化 Token: ${res.rawSetupToken}`);
    console.log("请立即访问 /setup 完成首位 Super Admin 创建，凭证消费后将立即失效。");
    console.log("========================================");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  logger.error("Failed to issue setup bootstrap token", {
    error: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
