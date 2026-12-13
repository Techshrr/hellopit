export type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export interface LogContext {
  requestId?: string;
  [key: string]: unknown;
}

export interface Logger {
  debug(message: string, meta?: LogContext): void;
  info(message: string, meta?: LogContext): void;
  warn(message: string, meta?: LogContext): void;
  error(message: string, meta?: LogContext): void;
  child(context: LogContext): Logger;
}

function getMinLogLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL;
  if (raw === "debug" || raw === "info" || raw === "warn" || raw === "error") {
    return raw;
  }
  return "info";
}

export function createLogger(
  moduleName: string,
  baseContext: LogContext = {},
  sink: (line: string) => void = (line) => {
    if (process.env.NODE_ENV !== "test" || process.env.DEBUG_TEST_LOGS === "1") {
      process.stdout.write(`${line}\n`);
    }
  }
): Logger {
  const emit = (level: LogLevel, message: string, meta: LogContext = {}) => {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[getMinLogLevel()]) {
      return;
    }

    const payload = {
      timestamp: new Date().toISOString(),
      level,
      module: moduleName,
      ...baseContext,
      ...meta,
      message,
    };

    sink(JSON.stringify(payload));
  };

  return {
    debug: (message, meta) => emit("debug", message, meta),
    info: (message, meta) => emit("info", message, meta),
    warn: (message, meta) => emit("warn", message, meta),
    error: (message, meta) => emit("error", message, meta),
    child: (context) => createLogger(moduleName, { ...baseContext, ...context }, sink),
  };
}
