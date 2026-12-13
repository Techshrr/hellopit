import { describe, expect, it } from "vitest";
import { FakeClock, SystemClock } from "@/shared/clock";
import { getValidatedV1Defaults, TRADE_CURRENCIES } from "@/shared/config/v1-defaults";
import { zhCN } from "@/shared/copy/zh-CN";
import { createLogger } from "@/shared/logger";
import {
  generatePublicId,
  isValidPublicId,
  PublicIdCollisionExhaustedError,
  withPublicIdCollisionRetry,
} from "@/shared/public-id";
import { ShutdownCoordinator } from "@/shared/shutdown";

describe("T01 共享基础设施单元测试", () => {
  it("应生成合法的 12 位小写 Base36 公开 ID 并通过校验", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = generatePublicId();
      expect(id).toHaveLength(12);
      expect(isValidPublicId(id)).toBe(true);
      ids.add(id);
    }
    expect(ids.size).toBe(200);
    expect(isValidPublicId("UPPERCASE123")).toBe(false);
    expect(isValidPublicId("short123")).toBe(false);
  });

  it("公开 ID 在 PG 23505 唯一约束冲突时应自动重试并恢复", async () => {
    const sequence = ["collision001", "collision002", "unique000003"];
    let index = 0;

    const result = await withPublicIdCollisionRetry(
      async (publicId) => {
        if (publicId.startsWith("collision")) {
          const err = new Error("duplicate key value violates unique constraint");
          (err as Error & { code: string }).code = "23505";
          throw err;
        }
        return publicId;
      },
      {
        maxAttempts: 5,
        idGenerator: () => sequence[index++] ?? "fallback0000",
      }
    );

    expect(result).toBe("unique000003");
    expect(index).toBe(3);
  });

  it("公开 ID 冲突超过最大重试次数应抛出 PublicIdCollisionExhaustedError，非 23505 错误应直接透传", async () => {
    await expect(
      withPublicIdCollisionRetry(
        async () => {
          throw Object.assign(new Error("unique violation"), {
            cause: { code: "23505" },
          });
        },
        { maxAttempts: 3, idGenerator: () => "sameid123456" }
      )
    ).rejects.toBeInstanceOf(PublicIdCollisionExhaustedError);

    await expect(
      withPublicIdCollisionRetry(async () => {
        throw new Error("connection lost");
      })
    ).rejects.toThrow("connection lost");
  });

  it("FakeClock 应确定性推进时间而 SystemClock 返回当前时间", () => {
    const fake = new FakeClock(new Date("2026-01-01T00:00:00.000Z"));
    expect(fake.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");

    fake.advanceBy(10 * 60 * 1000);
    expect(fake.now().toISOString()).toBe("2026-01-01T00:10:00.000Z");

    expect(() => fake.advanceBy(-1)).toThrow();

    const sys = new SystemClock();
    expect(Math.abs(sys.nowMs() - Date.now())).toBeLessThan(1000);
  });

  it("V1 默认配置应包含已批准的 8 项初始值且不含未批准业务数值", () => {
    const config = getValidatedV1Defaults();
    expect(config.publicIdLength).toBe(12);
    expect(config.publicIdFormat).toBe("base36-12");
    expect(config.usernameMinLength).toBe(3);
    expect(config.usernameMaxLength).toBe(20);
    expect(config.usernameChangeCooldownDays).toBe(180);
    expect(config.editWindowMinutes).toBe(10);
    expect(config.appendMaxCount).toBe(10);
    expect(config.appendMaxLength).toBe(2000);
    expect(config.tradeAutoExpireDays).toBe(30);
    expect(config.tradeSupportedCurrencies).toEqual(TRADE_CURRENCIES);
    expect(config.tradeAllowNegotiable).toBe(true);
  });

  it("简体中文集中文案与结构化 JSON 日志器应按预期工作", () => {
    expect(zhCN.site.name).toBe("HelloPit");
    const lines: string[] = [];
    const logger = createLogger("test-module", { requestId: "req-123" }, (line) =>
      lines.push(line)
    );
    logger.info("hello world", { userId: 42 });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.module).toBe("test-module");
    expect(parsed.requestId).toBe("req-123");
    expect(parsed.userId).toBe(42);
    expect(parsed.message).toBe("hello world");
  });

  it("ShutdownCoordinator 应按逆序释放资源且保持幂等", async () => {
    const order: string[] = [];
    const coordinator = new ShutdownCoordinator();
    coordinator.register("postgres", () => {
      order.push("postgres");
    });
    coordinator.register("redis", () => {
      order.push("redis");
    });

    await coordinator.shutdown("SIGTERM");
    await coordinator.shutdown("SIGINT");

    expect(order).toEqual(["redis", "postgres"]);
    expect(coordinator.isShuttingDown()).toBe(true);
  });
});
