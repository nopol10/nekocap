import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import type { TestOptions } from "./framework/test";
import { stackConfig, urls } from "./stack/config";

/**
 * Recording mode is one switch: E2E_VIDEO=1 (or `npm run test:video`).
 * It turns on video for every test and the on-screen step captions, cursor
 * and action effects. With it off, no overlay code touches the page.
 */
const recording = ["1", "true", "yes", "on"].includes(
  (process.env.E2E_VIDEO || "").toLowerCase(),
);
const viewport = { width: 1280, height: 720 };

export default defineConfig<TestOptions>({
  testDir: "./tests",
  outputDir: "./test-results",
  // Tests share one database, so each one creates its own uniquely named
  // data. They are safe to run in parallel.
  fullyParallel: true,
  workers: process.env.E2E_WORKERS
    ? Number(process.env.E2E_WORKERS)
    : recording
    ? 2
    : undefined,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: recording ? 180_000 : 60_000,
  expect: { timeout: 15_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  globalSetup: "./stack/global-setup.ts",

  use: {
    baseURL: urls.web,
    viewport,
    locale: "en-US",
    timezoneId: "Asia/Singapore",
    trace: recording ? "off" : "retain-on-failure",
    screenshot: recording ? "off" : "only-on-failure",
    video: recording ? { mode: "on", size: viewport } : "off",
    recordActions: recording,
    actionPace: process.env.E2E_VIDEO_PACE || "normal",
    videoOutputDir: recording ? path.join(__dirname, "videos") : "",
    allowExternalNetwork: !!process.env.E2E_ALLOW_EXTERNAL,
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport },
    },
  ],

  // Boots MongoDB, the Firebase Auth emulator, nekocap-server and the website.
  // If you already run `npm run stack` in another terminal it is reused.
  webServer: {
    command: "npx tsx stack/start-stack.ts",
    cwd: __dirname,
    url: `${urls.web}/privacy`,
    reuseExistingServer: true,
    timeout: 15 * 60_000,
    stdout: "pipe",
    stderr: "pipe",
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
  metadata: { stack: stackConfig },
});
