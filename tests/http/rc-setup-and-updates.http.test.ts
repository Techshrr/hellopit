import crypto from "node:crypto";
import http from "node:http";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bootstrapEmailDomainAllowlist,
  issueSetupBootstrapToken,
  registerWithEmail,
  verifyEmailWithToken,
} from "@/modules/identity";
import {
  serializeManifestForSigning,
  type SignedUpdateManifest,
  type UnsignedUpdateManifest,
} from "@/modules/updater";
import { FakeMailAdapter, FakeTurnstileAdapter } from "@/shared/adapters";
import { createDatabase } from "@/shared/db";
import { runMigrationsWithLock } from "@/shared/db/migrate";
import { createRedisClient } from "@/shared/redis";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl: BASE_TEST_DB_URL, redisUrl } = assertIsolatedTestEnv();

function buildDbUrl(baseUrl: string, dbName: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

function extractCookiePair(res: Response, name: string): string {
  const headersWithGetSetCookie = res.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const headers =
    typeof headersWithGetSetCookie.getSetCookie === "function"
      ? headersWithGetSetCookie.getSetCookie()
      : [res.headers.get("set-cookie") ?? ""];
  for (const h of headers) {
    const pair = h.split(";")[0]?.trim() ?? "";
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return "";
}

describe("RC 真实 Next.js HTTP 全链路：/setup 初始化、Admin 用户名登录、批量白名单与 /admin/updates 权限门禁", () => {
  const adminPool = new Pool({ connectionString: BASE_TEST_DB_URL });
  const dbName = `hp_rc_http_${crypto.randomBytes(4).toString("hex")}`;
  const scratchDbUrl = buildDbUrl(BASE_TEST_DB_URL, dbName);
  const pool = new Pool({ connectionString: scratchDbUrl });
  const db = createDatabase(pool);
  const redis = createRedisClient(redisUrl);
  const mailAdapter = new FakeMailAdapter();
  const turnstileAdapter = new FakeTurnstileAdapter();

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  let manifestServer: http.Server;
  let manifestUrl = "";
  let server: RunningNextServer;

  beforeAll(async () => {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    await runMigrationsWithLock(pool);

    const unsigned: UnsignedUpdateManifest = {
      version: "2.0.1",
      channel: "stable",
      releaseDate: "2026-12-15T02:00:00Z",
      releaseNotes: "HTTP 验收正式签名更新清单",
      minimumSupportedVersion: "2.0.0",
      supportedUpgradePaths: ["2.0.0", "2.0.0-rc.1"],
      requiredDatabaseVersion: 34,
      migrationInfo: {
        hasSchemaChanges: false,
        expandContractOnly: true,
        notes: "No breaking schema changes",
      },
      dockerImage: "ghcr.io/techshrr/hellopit:2.0.1",
      dockerImageDigest: `sha256:${"d".repeat(64)}`,
      artifactUrl: "https://releases.hellopit.invalid/v2.0.1/hellopit.tar.gz",
      artifactSha256: "e".repeat(64),
      securitySeverity: "low",
      compatibility: { postgresMinMajor: 17, redisMinMajor: 7, breakingChanges: [] },
      sequence: 201,
      keyId: "rc-http-key",
    };
    const canonical = serializeManifestForSigning(unsigned);
    const sig = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKey).toString("base64");
    const signedManifest: SignedUpdateManifest = { ...unsigned, signature: sig };

    manifestServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(signedManifest));
    });
    await new Promise<void>((resolve) => {
      manifestServer.listen(0, "127.0.0.1", () => {
        const addr = manifestServer.address();
        if (addr && typeof addr !== "string") {
          manifestUrl = `http://127.0.0.1:${addr.port}/manifest.json`;
        }
        resolve();
      });
    });

    server = await startRealNextServer({
      DATABASE_URL: scratchDbUrl,
      REDIS_URL: redisUrl,
      extraEnv: {
        HELLOPIT_APP_VERSION: "2.0.0",
        UPDATE_MANIFEST_URL: manifestUrl,
        UPDATE_TRUSTED_KEY_ID: "rc-http-key",
        UPDATE_TRUSTED_PUBLIC_KEY_PEM: publicKey.replace(/\n/g, "\\n"),
      },
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
    await new Promise<void>((resolve) => manifestServer?.close(() => resolve()));
    await redis.quit().catch(() => redis.disconnect());
    await pool.end().catch(() => undefined);
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await adminPool.end();
  });

  it("完整覆盖 /setup 一次性消费 -> 管理员用户名登录 -> 批量白名单 -> /admin/updates 权限隔离与重验证入队", async () => {
    // 1. 初始态：未初始化 & 白名单为空
    const statusBefore = await fetch(`${server.baseUrl}/api/v1/setup/status`);
    expect(statusBefore.status).toBe(200);
    expect(await statusBefore.json()).toEqual({
      initialized: false,
      adminCount: 0,
      allowlistConfigured: false,
      hasPendingSetupToken: false,
    });

    const setupPageBefore = await fetch(`${server.baseUrl}/setup`);
    expect(setupPageBefore.status).toBe(200);
    expect(await setupPageBefore.text()).toContain("系统首次安装");

    // 2. 签发一次性初始化凭证，并通过 HTTP 完成首位 Super Admin 创建
    const issued = await issueSetupBootstrapToken(db, { issuedBy: "rc-http-test" });
    const completeRes = await fetch(`${server.baseUrl}/api/v1/setup/complete`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({
        setupToken: issued.rawSetupToken,
        username: "rc_http_root",
        password: "SuperAdmin!987",
      }),
    });
    expect(completeRes.status).toBe(201);

    // 二次使用立即拒绝 409
    const reuseRes = await fetch(`${server.baseUrl}/api/v1/setup/complete`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({
        setupToken: issued.rawSetupToken,
        username: "rc_http_root2",
        password: "SuperAdmin!987",
      }),
    });
    expect(reuseRes.status).toBe(409);

    // 3. 在空白名单下，首位管理员退出后仍可通过用户名 + 密码重新登录
    const loginRes = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rc_http_root", password: "SuperAdmin!987" }),
    });
    expect(loginRes.status).toBe(200);
    const adminCookie = extractCookiePair(loginRes, "hellopit_session");
    expect(adminCookie).toContain("hellopit_session=");

    // 4. 未完成密码重验证前调用批量白名单与触发在线更新均返回 403 REAUTH_REQUIRED
    const batchBlocked = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        domains: ["example.com", "rc-partner.example"],
        reason: "未重验证测试",
      }),
    });
    expect(batchBlocked.status).toBe(403);
    expect(((await batchBlocked.json()) as { error: { code: string } }).error.code).toBe(
      "REAUTH_REQUIRED"
    );

    // 完成高敏密码重验证
    const reauthRes = await fetch(`${server.baseUrl}/api/v1/auth/reauthenticate`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ currentPassword: "SuperAdmin!987" }),
    });
    expect(reauthRes.status).toBe(200);

    // 重验证后批量添加白名单成功 + 搜索过滤
    const batchOk = await fetch(`${server.baseUrl}/api/v1/admin/email-allowlist`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        domains: ["example.com", "rc-partner.example"],
        reason: "HTTP 后台初始化白名单",
      }),
    });
    expect(batchOk.status).toBe(201);

    const searchAllowlist = await fetch(
      `${server.baseUrl}/api/v1/admin/email-allowlist?q=partner&status=enabled`,
      { headers: { Cookie: adminCookie } }
    );
    expect(searchAllowlist.status).toBe(200);
    const searchData = (await searchAllowlist.json()) as {
      entries: Array<{ normalizedDomain: string; createdByUsername: string | null }>;
    };
    expect(searchData.entries.map((e) => e.normalizedDomain)).toEqual(["rc-partner.example"]);
    expect(searchData.entries[0]?.createdByUsername).toBe("rc_http_root");

    // 5. 普通 Member 无法访问 /admin/updates 或任何更新接口（全 403）
    await bootstrapEmailDomainAllowlist(
      { db, redis },
      { domains: ["example.com"], actorLabel: "rc-http", reason: "ensure allowlist" }
    );
    const regMember = await registerWithEmail(
      { db, redis, mailAdapter, turnstileAdapter },
      {
        email: "rc_http_mem@example.com",
        username: "rc_http_mem",
        password: "Password!234",
        turnstileToken: "pass",
        remoteIp: "10.91.0.1",
      }
    );
    const mail = mailAdapter.sentMessages.at(-1)!;
    const token = /token=([A-Za-z0-9_-]+)/.exec(mail.text)![1]!;
    await verifyEmailWithToken({ db }, { token });
    const memberLoginRes = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({ email: regMember.user.username, password: "Password!234" }),
    });
    // 普通 Member 用用户名登录必须 401
    expect(memberLoginRes.status).toBe(401);

    const memberEmailLogin = await fetch(`${server.baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { Origin: server.baseUrl, "Content-Type": "application/json" },
      body: JSON.stringify({ email: "rc_http_mem@example.com", password: "Password!234" }),
    });
    expect(memberEmailLogin.status).toBe(200);
    const memberCookie = extractCookiePair(memberEmailLogin, "hellopit_session");

    const memberUpdatesPage = await fetch(`${server.baseUrl}/admin/updates`, {
      headers: { Cookie: memberCookie },
    });
    expect(await memberUpdatesPage.text()).toContain("403 无权访问系统更新中心");

    for (const [method, url] of [
      ["GET", "/api/v1/admin/updates"],
      ["POST", "/api/v1/admin/updates/check"],
      ["PATCH", "/api/v1/admin/updates/settings"],
      ["POST", "/api/v1/admin/updates/preflight"],
      ["POST", "/api/v1/admin/updates/apply"],
    ] as const) {
      const r = await fetch(`${server.baseUrl}${url}`, {
        method,
        headers: {
          Origin: server.baseUrl,
          Cookie: memberCookie,
          "Content-Type": "application/json",
        },
        body: method === "GET" ? undefined : "{}",
      });
      expect(r.status, `${method} ${url} must forbid normal Member`).toBe(403);
    }

    // 6. Admin 在线更新全流程：手动检测 2.0.1 -> 预检 -> 发起升级入队 202 -> 访问 /admin/updates SSR
    const checkRes = await fetch(`${server.baseUrl}/api/v1/admin/updates/check`, {
      method: "POST",
      headers: {
        Origin: server.baseUrl,
        Cookie: adminCookie,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    expect(checkRes.status).toBe(200);
    const checkJson = (await checkRes.json()) as {
      status: string;
      overview: { hasUpdateAvailable: boolean; latestManifest: { version: string } };
    };
    expect(checkJson.status).toBe("update_available");
    expect(checkJson.overview.latestManifest.version).toBe("2.0.1");

    const preflightRes = await fetch(`${server.baseUrl}/api/v1/admin/updates/preflight`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ targetVersion: "2.0.1" }),
    });
    expect(preflightRes.status).toBe(200);

    const applyRes = await fetch(`${server.baseUrl}/api/v1/admin/updates/apply`, {
      method: "POST",
      headers: { Origin: server.baseUrl, Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ targetVersion: "2.0.1", reason: "HTTP 在线更新排队验收" }),
    });
    expect(applyRes.status).toBe(202);

    const updatesPageRes = await fetch(`${server.baseUrl}/admin/updates`, {
      headers: { Cookie: adminCookie },
    });
    expect(updatesPageRes.status).toBe(200);
    const updatesHtml = await updatesPageRes.text();
    expect(updatesHtml).toContain("HelloPit 在线更新与维护中心");
    expect(updatesHtml).toContain("2.0.1");

    // 7. Admin PATCH /api/v1/admin/updates/settings 必须拒绝所有环回/内网/非 HTTPS SSRF 地址
    for (const ssrfUrl of [
      "http://127.0.0.1:8025/api/v1/messages",
      "http://localhost:5432/",
      "https://127.0.0.1/manifest.json",
      "http://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/manifest.json",
    ]) {
      const badSettings = await fetch(`${server.baseUrl}/api/v1/admin/updates/settings`, {
        method: "PATCH",
        headers: { Origin: server.baseUrl, Cookie: adminCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ manifestUrl: ssrfUrl }),
      });
      expect(badSettings.status, `Expected SSRF reject for ${ssrfUrl}`).toBe(400);
    }
  });
});
