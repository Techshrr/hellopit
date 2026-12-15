import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildComposeEnvForVersion,
  DockerComposeUpdateDriver,
} from "@/updater/driver";

describe("DockerComposeUpdateDriver (DEF-RC-005 regression)", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    for (const s of servers.splice(0, servers.length)) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  async function startStubHealthServer(
    handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
  ): Promise<string> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Unexpected server address");
    }
    return `http://127.0.0.1:${addr.port}/api/health`;
  }

  it("buildComposeEnvForVersion overrides or strips stale parent version env", () => {
    const baseEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      PATH: "/usr/bin",
      HELLOPIT_APP_VERSION: "2.0.0",
    };

    const withTarget = buildComposeEnvForVersion(baseEnv, "HELLOPIT_APP_VERSION", "2.0.2");
    expect(withTarget.HELLOPIT_APP_VERSION).toBe("2.0.2");
    expect(withTarget.PATH).toBe("/usr/bin");
    expect(baseEnv.HELLOPIT_APP_VERSION).toBe("2.0.0");

    const withoutTarget = buildComposeEnvForVersion(baseEnv, "HELLOPIT_APP_VERSION");
    expect("HELLOPIT_APP_VERSION" in withoutTarget).toBe(false);
    expect(withoutTarget.PATH).toBe("/usr/bin");
  });

  it("verifyHealthAndCoreEndpoints rejects 503 responses and triggers rollback guard", async () => {
    const url = await startStubHealthServer((_req, res) => {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "unhealthy" }));
    });

    const driver = new DockerComposeUpdateDriver({
      composeProjectName: "test",
      composeFilePath: "docker-compose.yml",
      envFilePath: ".env",
      healthCheckUrl: url,
      databaseUrl: "postgresql://hellopit:test@127.0.0.1:5432/hellopit",
      healthCheckTimeoutMs: 400,
    });

    await expect(driver.verifyHealthAndCoreEndpoints("2.0.2")).rejects.toThrow(/http=503/);
  });

  it("verifyHealthAndCoreEndpoints rejects HTTP 200 when reported version does not match targetVersion", async () => {
    const url = await startStubHealthServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", version: "2.0.1" }));
    });

    const driver = new DockerComposeUpdateDriver({
      composeProjectName: "test",
      composeFilePath: "docker-compose.yml",
      envFilePath: ".env",
      healthCheckUrl: url,
      databaseUrl: "postgresql://hellopit:test@127.0.0.1:5432/hellopit",
      healthCheckTimeoutMs: 400,
    });

    await expect(driver.verifyHealthAndCoreEndpoints("2.0.2")).rejects.toThrow(
      /version=2\.0\.1!=expected:2\.0\.2/
    );
  });

  it("verifyHealthAndCoreEndpoints succeeds when status=ok and version matches targetVersion", async () => {
    const url = await startStubHealthServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", version: "2.0.2" }));
    });

    const driver = new DockerComposeUpdateDriver({
      composeProjectName: "test",
      composeFilePath: "docker-compose.yml",
      envFilePath: ".env",
      healthCheckUrl: url,
      databaseUrl: "postgresql://hellopit:test@127.0.0.1:5432/hellopit",
      healthCheckTimeoutMs: 1_000,
    });

    await expect(driver.verifyHealthAndCoreEndpoints("2.0.2")).resolves.toBeUndefined();
  });
});
