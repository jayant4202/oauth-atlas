import { defineConfig, devices } from "@playwright/test";

// End-to-end tests run against `wrangler dev` with a seeded local D1 (npm run dev:e2e): the real
// Worker, headers, routing and service worker. ENVIRONMENT=test keeps the production CSP except
// `upgrade-insecure-requests`, which WebKit would otherwise apply to http://localhost.
// Live generation is off; generation flows are tested with mocked API responses.
const PORT = 8799;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 45_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Request mocks can't see requests a service worker handles, so it is blocked by default and
    // allowed only in the offline tests (resilience.spec.js → "offline").
    serviceWorkers: "block",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "tablet", use: { ...devices["iPad Mini"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    command: "npm run dev:e2e",
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { WRANGLER_SEND_METRICS: "false" },
  },
});
