import { createLogger } from "./logger";

const logger = createLogger("shutdown");

export type ShutdownHook = () => Promise<void> | void;

export class ShutdownCoordinator {
  private readonly hooks: Array<{ name: string; fn: ShutdownHook }> = [];
  private shuttingDown = false;
  private registeredSignals = false;

  register(name: string, fn: ShutdownHook): void {
    this.hooks.push({ name, fn });
  }

  isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  async shutdown(reason: string): Promise<void> {
    if (this.shuttingDown) {
      return;
    }
    this.shuttingDown = true;
    logger.info("Starting graceful shutdown", { reason, hookCount: this.hooks.length });

    // 后注册先释放（如先停 Worker/Server，再关 Redis 与 Postgres）
    for (const hook of [...this.hooks].reverse()) {
      try {
        await hook.fn();
        logger.info("Shutdown hook completed", { hook: hook.name });
      } catch (error) {
        logger.error("Shutdown hook failed", {
          hook: hook.name,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  attachProcessSignals(onDone?: (exitCode: number) => void): void {
    if (this.registeredSignals) {
      return;
    }
    this.registeredSignals = true;

    const handle = (signal: NodeJS.Signals) => {
      void this.shutdown(signal)
        .then(() => {
          onDone?.(0);
        })
        .catch(() => {
          onDone?.(1);
        });
    };

    process.once("SIGTERM", handle);
    process.once("SIGINT", handle);
  }
}
