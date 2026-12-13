import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertIsolatedTestEnv } from "../helpers/env-guard";
import { startRealNextServer, type RunningNextServer } from "../helpers/next-server";

const { databaseUrl, redisUrl } = assertIsolatedTestEnv();

describe("T01 真实 Next.js HTTP 运行时集成测试", () => {
  let server: RunningNextServer;

  beforeAll(async () => {
    server = await startRealNextServer({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
    });
  }, 60_000);

  afterAll(async () => {
    await server?.stop();
  });

  it("GET /api/health 应通过真实 HTTP 验证 PostgreSQL 与 Redis 均健康且禁止缓存", async () => {
    const res = await fetch(`${server.baseUrl}/api/health`, {
      headers: { "x-request-id": "http-test-req-1" },
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-request-id")).toBe("http-test-req-1");

    const body = (await res.json()) as {
      status: string;
      checks: { postgres: string; redis: string };
      timestamp: string;
    };

    expect(body.status).toBe("ok");
    expect(body.checks.postgres).toBe("ok");
    expect(body.checks.redis).toBe("ok");
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it("GET / 应返回 lang=zh-CN 的 SSR 简体中文页面", async () => {
    const res = await fetch(`${server.baseUrl}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('lang="zh-CN"');
    expect(html).toContain("HelloPit");
  });
});
