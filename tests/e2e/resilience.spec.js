// Error handling and fallbacks under bad networks: retries, timeouts, no response, server errors,
// rate limits, Cloudflare HTML error pages, dropped streams, render races and offline mode.
import { test, expect } from "@playwright/test";
import { watch, jsonBody } from "./helpers.js";

const FAST_CONFIG = { appName: "OAuth Atlas", generation: { enabled: true, reason: null, perVisitorPerDay: 3, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: true, timeoutMs: 3000 }, build: { version: "1.4.0", commit: "dev" } };
// Errors these tests provoke on purpose show up as "Failed to load resource" console lines.
const EXPECTED = [/Failed to load resource/, /net::ERR_FAILED|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED/, /api\/(guides|generate|config|client-error)/];

test("E2E-RS-01 transient 503s are retried and the page loads", async ({ page }) => {
  let n = 0;
  await page.route("**/api/guides", async (r) => (++n <= 2 ? r.fulfill(jsonBody({ error: { code: "storage_unavailable", message: "busy" } }, 503)) : r.fallback()));
  await page.goto("/");
  await expect(page.locator(".app-card")).toHaveCount(9);
  expect(n).toBe(3);
});

test("E2E-RS-02 a persistent server error shows a clear message, a reference and a working Try again", async ({ page }) => {
  const w = watch(page, { allow: EXPECTED });
  let fail = true;
  await page.route("**/api/guides", (r) => (fail ? r.fulfill(jsonBody({ error: { code: "internal", message: "Something went wrong. Reference: abc" } }, 500, { "x-trace-id": "f".repeat(32) })) : r.fallback()));
  const report = page.waitForRequest((req) => req.url().endsWith("/api/client-error") && req.method() === "POST");
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Service hiccup" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Reference: " + "f".repeat(32));
  const sent = JSON.parse((await report).postData());
  expect(sent).toMatchObject({ kind: "api", status: 500, trace: "f".repeat(32) });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".app-card")).toHaveCount(9);
  w.assertClean();
});

test("E2E-RS-03 no response at all (network failure) is reported as a connection problem", async ({ page }) => {
  await page.route("**/api/guides", (r) => r.abort("failed"));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Connection problem" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("E2E-RS-04 a hung request times out (configurable) instead of spinning forever", async ({ page }) => {
  await page.route("**/api/config", (r) => r.fulfill(jsonBody(FAST_CONFIG)));
  await page.route("**/api/guides/zoom", () => { /* never answer */ });
  await page.goto("/about"); // loads the config (client timeout 3 s) first
  await expect(page.locator("#build")).toHaveText(/^v/);
  await page.evaluate(() => { history.pushState({}, "", "/g/zoom"); dispatchEvent(new PopStateEvent("popstate")); });
  await expect(page.getByRole("heading", { name: "This is taking too long" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("E2E-RS-05 rate limiting is explained, not shown as a crash", async ({ page }) => {
  await page.route("**/api/guides", (r) => r.fulfill(jsonBody({ error: { code: "rate_limited", message: "Too many requests. Slow down a little." } }, 429, { "retry-after": "60" })));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Slow down a little" })).toBeVisible();
});

test("E2E-RS-06 a Cloudflare HTML error page (502) becomes a friendly message", async ({ page }) => {
  await page.route("**/api/guides", (r) => r.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad gateway</body></html>" }));
  await page.goto("/");
  await expect(page.locator("main")).toContainText("temporarily unavailable");
  await expect(page.locator("main")).not.toContainText("<html>");
});

test("E2E-RS-07 a slow, superseded page never overwrites the page the user moved to", async ({ page }) => {
  await page.goto("/about");
  await page.route("**/api/guides/zoom", async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.fallback(); });
  await page.evaluate(() => { history.pushState({}, "", "/g/zoom"); dispatchEvent(new PopStateEvent("popstate")); });
  await page.getByRole("link", { name: "Library" }).first().click();
  await expect(page.locator(".app-card").first()).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".app-card").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).not.toContainText("Zoom");
});

test("E2E-RS-08 generation: no response before the run starts → clear message and retry", async ({ page }) => {
  await page.route("**/api/config", (r) => r.fulfill(jsonBody(FAST_CONFIG)));
  await page.route("**/api/generate", (r) => r.abort("failed"));
  await page.goto("/new");
  await page.getByLabel("App name or website").fill("Acme");
  await page.getByRole("button", { name: "Research and write the guide" }).click();
  await expect(page.locator(".run-status")).toContainText("may not have started");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("E2E-RS-09 generation: a dropped stream falls back to polling and still finishes", async ({ page }) => {
  await page.route("**/api/config", (r) => r.fulfill(jsonBody(FAST_CONFIG)));
  // Stream sends the run id and one step, then ends without "done" (connection dropped).
  const sse = `event: run\ndata: ${JSON.stringify({ run_id: "run_drop1", trace_id: "2".repeat(32) })}\n\n` +
    `event: step\ndata: ${JSON.stringify({ seq: 1, agent: "orchestrator", phase: "plan", status: "done", message: "Planned" })}\n\n`;
  await page.route("**/api/generate", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: sse }));
  await page.route("**/api/runs/run_drop1", (r) => r.fulfill(jsonBody({ id: "run_drop1", status: "succeeded", result_slug: "slack", steps: [{ seq: 2, agent: "writer", phase: "write", status: "done", message: "Draft ready" }] })));
  await page.goto("/new");
  await page.getByLabel("App name or website").fill("Acme");
  await page.getByRole("button", { name: "Research and write the guide" }).click();
  await expect(page).toHaveURL(/\/g\/slack$/, { timeout: 20_000 });
});

test("E2E-RS-10 generation: a 429 daily limit is explained without a retry loop", async ({ page }) => {
  await page.route("**/api/config", (r) => r.fulfill(jsonBody(FAST_CONFIG)));
  await page.route("**/api/generate", (r) => r.fulfill(jsonBody({ error: { code: "visitor_daily_limit", message: "You’ve used today’s 3 guides." } }, 429)));
  await page.goto("/new?q=Acme");
  await page.getByRole("button", { name: "Research and write the guide" }).click();
  await expect(page.locator(".run-status")).toContainText("today’s 3 guides");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test.describe("offline (service worker)", () => {
  test.use({ serviceWorkers: "allow" });
  test.skip(({ browserName }) => browserName !== "chromium", "Playwright supports service-worker offline emulation reliably in Chromium");

  test("E2E-RS-11 a guide opened before stays readable offline, labelled as a saved copy", async ({ page, context }) => {
    await page.goto("/g/github");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("GitHub");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload(); // now controlled by the service worker, which saves the guide
    await expect(page.getByRole("heading", { level: 1 })).toContainText("GitHub");
    // Guides are HTTP-cacheable for 60 s, so within a minute the browser cache answers first (fresh
    // enough not to label). Clear it to simulate coming back later with no connection.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.clearBrowserCache");
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("GitHub");
    await expect(page.locator(".callout.warn").first()).toContainText("saved on this device");
    await context.setOffline(false);
  });

  test("E2E-RS-13 losing and regaining the connection shows and clears the offline banner", async ({ page, context }) => {
    await page.goto("/about");
    await expect(page.locator("#netbar")).toBeHidden();
    await context.setOffline(true);
    await expect(page.locator("#netbar")).toBeVisible();
    await expect(page.locator("#netbar")).toContainText("offline");
    await context.setOffline(false);
    await expect(page.locator("#netbar")).toBeHidden();
    await expect(page.locator(".toast")).toContainText("Back online");
  });

  test("E2E-RS-12 an unopened guide offline says so and offers Try again", async ({ page, context }) => {
    await page.goto("/");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.locator(".app-card").first()).toBeVisible();
    await context.setOffline(true);
    await page.goto("/g/hubspot");
    await expect(page.getByRole("heading", { name: /You’re offline|Connection problem/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await context.setOffline(false);
  });
});
