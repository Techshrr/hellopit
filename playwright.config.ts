import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  retries: 0,
  reporter: "list",
  use: {
    headless: true,
    channel: process.env.PW_CHANNEL || (process.platform === "win32" ? "chrome" : undefined),
    viewport: { width: 1280, height: 800 },
    trace: "off",
  },
});
