// Playwright config for the Habit Tracker.
// - Boots uvicorn with an isolated SQLite DB (HABIT_DB_PATH).
// - Runs the suite across Chromium, Firefox, and WebKit.
// - Perf suite is constrained to Chromium (it relies on PerformancePaintTiming).

const { defineConfig, devices } = require("@playwright/test");
const path = require("path");
const os = require("os");

const PORT = process.env.PW_PORT || "8766";
const HOST = "127.0.0.1";
const BASE_URL = `http://${HOST}:${PORT}`;
const TEST_DB = path.join(os.tmpdir(), `habit-tracker-test-${process.pid}.db`);

module.exports = defineConfig({
  testDir: "./tests",
  fullyParallel: false, // single SQLite DB shared by all tests
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  outputDir: "test-results",

  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    viewport: { width: 1280, height: 800 },
    // Disable our entrance animations so axe color-contrast samples the final
    // (opaque) state, and so visual screenshots are deterministic.
    reducedMotion: "reduce",
  },

  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],

  webServer: {
    command: `./.venv/bin/python -m uvicorn app:app --host ${HOST} --port ${PORT} --log-level warning`,
    url: `${BASE_URL}/api/habits`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: {
      HABIT_DB_PATH: TEST_DB,
    },
  },
});
