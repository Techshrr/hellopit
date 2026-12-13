export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://hellopit_test:hellopit_test@127.0.0.1:55432/hellopit_test";

export const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:56379";

export function assertIsolatedTestEnv(): { databaseUrl: string; redisUrl: string } {
  const dbUrl = new URL(TEST_DATABASE_URL);
  const redisUrl = new URL(TEST_REDIS_URL);
  const allowedHosts = new Set(["127.0.0.1", "localhost", "postgres_test", "redis_test"]);

  if (!allowedHosts.has(dbUrl.hostname) || !dbUrl.pathname.includes("test")) {
    throw new Error(
      `Refusing to run integration tests against non-isolated database: ${dbUrl.hostname}${dbUrl.pathname}`
    );
  }

  if (!allowedHosts.has(redisUrl.hostname)) {
    throw new Error(
      `Refusing to run integration tests against non-isolated redis: ${redisUrl.hostname}`
    );
  }

  return { databaseUrl: TEST_DATABASE_URL, redisUrl: TEST_REDIS_URL };
}
