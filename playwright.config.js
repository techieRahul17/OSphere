// Browser tests run against the real web app and API, with ClickHouse replaced by the mock.
import { defineConfig, devices } from "@playwright/test";

const PORT = 4400;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Eight browsers starting at once starve the page of its first responses on a laptop; four finish sooner.
  workers: process.env.CI ? undefined : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `node tests/helpers/e2e-server.js ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/live`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
