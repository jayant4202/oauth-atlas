import { defineConfig, devices } from "@playwright/test";

// Post-deploy live suite: browser checks against the deployed Worker instead of the local dev server.
// Read-only: it never starts a generation run, so it costs nothing. Used by .github/workflows/smoke.yml
// after every production deploy and daily.
//
//   LIVE_BASE_URL=https://oauth-atlas.apps.jayantgoswami.com npm run test:live
//   LIVE_BASE_URL=https://oauth-atlas.<account>.workers.dev npm run test:live    (what CI uses: Bot Fight
//                                       Mode challenges GitHub runners on *.jayantgoswami.com)
const BASE = process.env.LIVE_BASE_URL;
if (!BASE || !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(BASE)) {
  throw new Error("Set LIVE_BASE_URL to the deployment to test, e.g. https://oauth-atlas.apps.jayantgoswami.com (no trailing slash).");
}

export default defineConfig({
  testDir: "tests/live",
  // One test at a time, paced (LIVE_PACE_MS in tests/live/live.spec.js): the Worker rate-limits API calls
  // per visitor (API_REQUESTS_PER_VISITOR_PER_MINUTE, 60 in production) and the whole suite comes from
  // one IP address. The suite must respect the limit, not bypass it.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 1, // the network between the runner and the edge is not ours; one retry, reported as flaky
  workers: 1,
  timeout: 90_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never", outputFolder: "playwright-report-live" }]] : [["list"]],
  use: {
    baseURL: BASE,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, grepInvert: /@network/ },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, grepInvert: /@network/ },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, grepInvert: /@network/ },
    { name: "tablet", use: { ...devices["iPad Mini"] }, grepInvert: /@network/ },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] }, grepInvert: /@network/ },
    { name: "mobile-safari", use: { ...devices["iPhone 14"] }, grepInvert: /@network/ },
    // Slow network: Chromium with CDP throttling to "Slow 3G"-like conditions (see live.spec.js).
    { name: "slow-network", use: { ...devices["Pixel 7"] }, grep: /@network/ },
  ],
});
