import { Queue, Worker, type ConnectionOptions, type Job, type JobsOptions } from "bullmq";
import { getEnv } from "../env";
import { createLogger } from "../logger";

const logger = createLogger("queue");

export const DEFAULT_QUEUE_NAME = "hellopit-jobs";

export function parseRedisConnectionOptions(
  redisUrl: string = getEnv().REDIS_URL
): ConnectionOptions {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace(/^\//, "");
  const db = dbPath ? Number(dbPath) : 0;

  return {
    host: parsed.hostname || "127.0.0.1",
    port: parsed.port ? Number(parsed.port) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: Number.isFinite(db) ? db : 0,
    maxRetriesPerRequest: null,
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
  };
}

export interface EnqueueJobOptions {
  jobId?: string;
  attempts?: number;
  backoffDelayMs?: number;
  delayMs?: number;
}

export interface FailedJobRecord {
  id: string | undefined;
  name: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
}

export interface QueueClient<TData = Record<string, unknown>> {
  readonly queueName: string;
  enqueue(
    jobName: string,
    data: TData,
    options?: EnqueueJobOptions
  ): Promise<{ jobId: string | undefined }>;
  listFailedJobs(start?: number, end?: number): Promise<FailedJobRecord[]>;
  getCounts(): Promise<Record<string, number>>;
  obliterate(): Promise<void>;
  close(): Promise<void>;
}

/**
 * 将 Outbox/业务幂等键规范化为 BullMQ 允许的自定义 Job ID：
 * BullMQ 禁止 custom jobId 含有 `:`（除非恰巧匹配三段式老式 repeat 格式），
 * 采用无碰撞双射转义（`_` -> `_u`, `:` -> `_c`），确保既不抛错又保留严格幂等性。
 */
export function sanitizeQueueJobId(rawJobId: string): string {
  return rawJobId.replace(/_/g, "_u").replace(/:/g, "_c");
}

export function createQueueClient<TData = Record<string, unknown>>(
  queueName: string = DEFAULT_QUEUE_NAME,
  options: { redisUrl?: string; prefix?: string } = {}
): QueueClient<TData> {
  const connection = parseRedisConnectionOptions(options.redisUrl);
  const queue = new Queue(queueName, {
    connection,
    prefix: options.prefix ?? "hellopit:bull",
  });

  return {
    queueName,
    async enqueue(jobName, data, jobOpts = {}) {
      const bullOpts: JobsOptions = {
        jobId: jobOpts.jobId ? sanitizeQueueJobId(jobOpts.jobId) : undefined,
        attempts: jobOpts.attempts ?? 3,
        backoff: {
          type: "exponential",
          delay: jobOpts.backoffDelayMs ?? 100,
        },
        delay: jobOpts.delayMs,
        removeOnComplete: false,
        removeOnFail: false,
      };
      const job = await queue.add(jobName, data, bullOpts);
      return { jobId: job.id };
    },

    async listFailedJobs(start = 0, end = 50) {
      const jobs = await queue.getFailed(start, end);
      return jobs.map((job) => ({
        id: job.id,
        name: job.name,
        data: job.data,
        failedReason: job.failedReason,
        attemptsMade: job.attemptsMade,
      }));
    },

    async getCounts() {
      return queue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
    },

    async obliterate() {
      await queue.obliterate({ force: true });
    },

    async close() {
      await queue.close();
    },
  };
}

export interface WorkerRuntime {
  close(): Promise<void>;
}

export function createWorkerRuntime<TData = Record<string, unknown>>(
  queueName: string,
  processor: (job: Job<TData>) => Promise<unknown>,
  options: {
    redisUrl?: string;
    prefix?: string;
    concurrency?: number;
  } = {}
): WorkerRuntime {
  const connection = parseRedisConnectionOptions(options.redisUrl);
  const worker = new Worker<TData>(queueName, processor, {
    connection,
    prefix: options.prefix ?? "hellopit:bull",
    concurrency: options.concurrency ?? 5,
  });

  worker.on("failed", (job, err) => {
    logger.warn("Worker job attempt failed", {
      queueName,
      jobId: job?.id,
      jobName: job?.name,
      attemptsMade: job?.attemptsMade,
      error: err.message,
    });
  });

  worker.on("error", (err) => {
    logger.error("Worker runtime error", {
      queueName,
      error: err.message,
    });
  });

  return {
    async close() {
      await worker.close(false);
    },
  };
}
