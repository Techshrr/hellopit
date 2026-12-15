import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface UpdateExecutionDriver {
  checkDiskSpaceMb(targetDir: string): Promise<number>;
  backupDatabaseAndConfig(
    runPublicId: string,
    backupDir: string
  ): Promise<{ backupPath: string; bytes: number }>;
  downloadArtifact(
    artifactUrl: string,
    destPath: string
  ): Promise<{ artifactPath: string; sha256: string; bytes: number }>;
  switchProgramVersion(params: {
    targetVersion: string;
    artifactPath: string;
    dockerImage: string;
    dockerImageDigest: string;
  }): Promise<void>;
  runDatabaseMigrations(targetVersion: string): Promise<void>;
  restartServices(targetVersion: string): Promise<void>;
  verifyHealthAndCoreEndpoints(targetVersion: string): Promise<void>;
  rollbackToPreviousVersion(previousVersion: string): Promise<void>;
}

export interface DockerComposeDriverOptions {
  composeProjectName: string;
  composeFilePath: string;
  envFilePath: string;
  healthCheckUrl: string;
  databaseUrl: string;
  versionEnvKey?: string;
  healthCheckTimeoutMs?: number;
}

/**
 * 构造传递给 `docker compose` 的环境映射，避免守护进程启动时加载的旧 `HELLOPIT_APP_VERSION`
 * 覆盖 `--env-file` 或目标版本号，从而保证镜像标签与迁移容器版本真实切换。
 */
export function buildComposeEnvForVersion(
  baseEnv: NodeJS.ProcessEnv,
  versionKey: string,
  targetVersion?: string
): NodeJS.ProcessEnv {
  const nextEnv: NodeJS.ProcessEnv = { ...baseEnv };
  if (targetVersion) {
    nextEnv[versionKey] = targetVersion;
  } else {
    delete nextEnv[versionKey];
  }
  return nextEnv;
}

/**
 * 生产/服务器受控 Docker Compose 更新驱动：
 * - 全部子进程调用均采用 `execFile` 固定参数数组（严格禁止 `shell: true`）；
 * - 仅允许在独立隔离的特权 Updater 容器/宿主机进程内运行，Web 应用严禁持有此能力。
 */
export class DockerComposeUpdateDriver implements UpdateExecutionDriver {
  private readonly opts: DockerComposeDriverOptions;

  constructor(opts: DockerComposeDriverOptions) {
    this.opts = opts;
  }

  private get versionKey(): string {
    return this.opts.versionEnvKey ?? "HELLOPIT_APP_VERSION";
  }

  private async runCompose(
    args: string[],
    targetVersion?: string
  ): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync(
      "docker",
      [
        "compose",
        "-p",
        this.opts.composeProjectName,
        "-f",
        this.opts.composeFilePath,
        "--env-file",
        this.opts.envFilePath,
        ...args,
      ],
      {
        timeout: 180_000,
        maxBuffer: 10 * 1024 * 1024,
        env: buildComposeEnvForVersion(process.env, this.versionKey, targetVersion),
      }
    );
  }

  private async writeVersionEnv(version: string): Promise<void> {
    if (!/^[0-9A-Za-z._-]+$/.test(version)) {
      throw new Error(`Invalid version token: ${version}`);
    }
    const existing = fs.existsSync(this.opts.envFilePath)
      ? await fsp.readFile(this.opts.envFilePath, "utf8")
      : "";
    const lines = existing.split(/\r?\n/).filter((l) => l.length > 0);
    const updateLines = new Map<string, string>();
    updateLines.set(this.versionKey, version);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      const idx = line.indexOf("=");
      if (idx > 0) {
        const key = line.slice(0, idx).trim();
        if (updateLines.has(key)) {
          out.push(`${key}=${updateLines.get(key)}`);
          seen.add(key);
          continue;
        }
      }
      out.push(line);
    }
    for (const [k, v] of updateLines.entries()) {
      if (!seen.has(k)) {
        out.push(`${k}=${v}`);
      }
    }
    await fsp.writeFile(this.opts.envFilePath, `${out.join("\n")}\n`, "utf8");
  }

  async checkDiskSpaceMb(targetDir: string): Promise<number> {
    await fsp.mkdir(targetDir, { recursive: true });
    const stats = await fsp.statfs(targetDir);
    return Math.floor((Number(stats.bavail) * Number(stats.bsize)) / (1024 * 1024));
  }

  async backupDatabaseAndConfig(
    runPublicId: string,
    backupDir: string
  ): Promise<{ backupPath: string; bytes: number }> {
    await fsp.mkdir(backupDir, { recursive: true });
    const safeId = runPublicId.replace(/[^a-zA-Z0-9_-]/g, "");
    const outPath = path.join(backupDir, `hellopit_pre_update_${safeId}.dump`);

    const dbParsed = new URL(this.opts.databaseUrl);
    const dbName = dbParsed.pathname.replace(/^\//, "") || "hellopit";
    const dbUser = decodeURIComponent(dbParsed.username || "hellopit");

    const { stdout } = await execFileAsync(
      "docker",
      [
        "compose",
        "-p",
        this.opts.composeProjectName,
        "-f",
        this.opts.composeFilePath,
        "exec",
        "-T",
        "postgres",
        "pg_dump",
        "-U",
        dbUser,
        "-Fc",
        dbName,
      ],
      { encoding: "buffer", timeout: 180_000, maxBuffer: 256 * 1024 * 1024 }
    );
    await fsp.writeFile(outPath, stdout);
    const st = await fsp.stat(outPath);
    if (st.size < 128) {
      throw new Error(`Backup dump file unexpectedly small: ${st.size} bytes`);
    }
    return { backupPath: outPath, bytes: st.size };
  }

  async downloadArtifact(
    artifactUrl: string,
    destPath: string
  ): Promise<{ artifactPath: string; sha256: string; bytes: number }> {
    await fsp.mkdir(path.dirname(destPath), { recursive: true });
    const res = await fetch(artifactUrl, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Artifact download failed with HTTP ${res.status}`);
    }
    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    await fsp.writeFile(destPath, buf);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    return { artifactPath: destPath, sha256, bytes: buf.byteLength };
  }

  async switchProgramVersion(params: {
    targetVersion: string;
    artifactPath: string;
    dockerImage: string;
    dockerImageDigest: string;
  }): Promise<void> {
    // 若交付制品为离线 Docker tar 归档（而非 JSON 描述包），载入本地 Docker 镜像仓库
    const lower = params.artifactPath.toLowerCase();
    if (lower.endsWith(".tar") || lower.endsWith(".tar.gz") || lower.endsWith(".tgz")) {
      await execFileAsync("docker", ["load", "-i", params.artifactPath], {
        timeout: 180_000,
      });
    }
    await this.writeVersionEnv(params.targetVersion);
  }

  async runDatabaseMigrations(targetVersion: string): Promise<void> {
    await this.runCompose(
      ["run", "--rm", "--no-deps", "web", "node", "dist/migrate.cjs"],
      targetVersion
    );
  }

  async restartServices(targetVersion: string): Promise<void> {
    await this.runCompose(
      ["up", "-d", "--no-deps", "--force-recreate", "web", "worker"],
      targetVersion
    );
  }

  async verifyHealthAndCoreEndpoints(targetVersion: string): Promise<void> {
    const timeoutMs =
      this.opts.healthCheckTimeoutMs ??
      (Number(process.env.UPDATER_HEALTH_TIMEOUT_MS) || 60_000);
    const deadline = Date.now() + timeoutMs;
    let lastError = "timeout";
    while (Date.now() < deadline) {
      try {
        const res = await fetch(this.opts.healthCheckUrl, { cache: "no-store" });
        if (res.status === 200) {
          const json = (await res.json().catch(() => ({}))) as {
            status?: string;
            version?: string;
          };
          if (
            json.status === "ok" &&
            (!targetVersion || json.version === targetVersion)
          ) {
            return;
          }
          if (json.status !== "ok") {
            lastError = `status=${json.status ?? "unknown"}`;
          } else {
            lastError = `version=${json.version ?? "missing"}!=expected:${targetVersion}`;
          }
        } else {
          lastError = `http=${res.status}`;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
    throw new Error(`Health check failed after service restart: ${lastError}`);
  }

  async rollbackToPreviousVersion(previousVersion: string): Promise<void> {
    await this.writeVersionEnv(previousVersion);
    await this.runCompose(
      ["up", "-d", "--no-deps", "--force-recreate", "web", "worker"],
      previousVersion
    );
  }
}
