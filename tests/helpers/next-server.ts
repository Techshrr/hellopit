import { execSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const UNSAFE_PORTS = new Set([6000, 6665, 6666, 6667, 6668, 6669, 6697, 10080]);

async function allocateEphemeralPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("Failed to allocate free port")));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function getFreePort(): Promise<number> {
  for (let i = 0; i < 10; i++) {
    const port = await allocateEphemeralPort();
    if (!UNSAFE_PORTS.has(port)) return port;
  }
  return allocateEphemeralPort();
}

export interface RunningNextServer {
  baseUrl: string;
  stop: () => Promise<void>;
}

export async function startRealNextServer(envOverrides: {
  DATABASE_URL: string;
  REDIS_URL: string;
  extraEnv?: Record<string, string>;
}): Promise<RunningNextServer> {
  const cwd = process.cwd();
  const buildIdPath = path.join(cwd, ".next", "BUILD_ID");
  if (!fs.existsSync(buildIdPath)) {
    execSync("pnpm build", { cwd, stdio: "inherit" });
  }

  const port = await getFreePort();
  const nextBin = path.join(cwd, "node_modules", "next", "dist", "bin", "next");

  const child: ChildProcess = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd,
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        APP_URL: `http://127.0.0.1:${port}`,
        DATABASE_URL: envOverrides.DATABASE_URL,
        REDIS_URL: envOverrides.REDIS_URL,
        ...(envOverrides.extraEnv ?? {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let stderrBuffer = "";
  child.stderr?.on("data", (chunk) => {
    stderrBuffer += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 45_000;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Next.js server exited prematurely (${child.exitCode}): ${stderrBuffer}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status === 200 || res.status === 503) {
        return {
          baseUrl,
          stop: async () => {
            if (child.exitCode === null) {
              child.kill("SIGTERM");
              await new Promise<void>((resolve) => {
                const timer = setTimeout(() => {
                  child.kill("SIGKILL");
                  resolve();
                }, 5000);
                child.once("exit", () => {
                  clearTimeout(timer);
                  resolve();
                });
              });
            }
          },
        };
      }
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  child.kill("SIGKILL");
  throw new Error(`Timed out waiting for Next.js server at ${baseUrl}. stderr: ${stderrBuffer}`);
}
