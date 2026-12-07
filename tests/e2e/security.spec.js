// Security checks run every release (in CI) against the real Worker. HTTP-level checks run once
// (Chromium project); the XSS rendering test runs in every browser engine.
import { test, expect } from "@playwright/test";
import { jsonBody } from "./helpers.js";

const serverOnly = (testInfo) => test.skip(testInfo.project.name !== "chromium", "server checks run once");

test("E2E-SEC-01 every page and API response carries the security headers and a trace id", async ({ request }, testInfo) => {
  serverOnly(testInfo);
  for (const path of ["/", "/g/github", "/new", "/about", "/api/health", "/api/guides", "/nope", "/g/github.md", "/logos/github.svg", "/bg-agents.svg"]) {
    const h = (await request.get(path)).headers();
    expect(h["content-security-policy"], path).toContain("default-src 'self'");
    expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"], path).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect(h["strict-transport-security"], path).toContain("max-age=63072000");
    expect(h["x-content-type-options"], path).toBe("nosniff");
    expect(h["x-frame-options"], path).toBe("DENY");
    expect(h["referrer-policy"], path).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"], path).toContain("camera=()");
    expect(h["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(h["x-trace-id"], path).toMatch(/^[0-9a-f]{32}$/);
  }
});

test("E2E-SEC-02 state-changing endpoints refuse cross-site, non-JSON and oversized requests", async ({ request }, testInfo) => {
  serverOnly(testInfo);
  const xsite = await request.post("/api/guides/github/feedback", { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { kind: "helpful" } });
  expect(xsite.status()).toBe(403);
  const ctype = await request.post("/api/client-error", { headers: { "content-type": "text/plain" }, data: "x" });
  expect(ctype.status()).toBe(415);
  const big = await request.post("/api/guides/github/feedback", { headers: { "content-type": "application/json" }, data: JSON.stringify({ kind: "helpful", pad: "x".repeat(5000) }) });
  expect(big.status()).toBe(413);
  const method = await request.delete("/api/guides");
  expect(method.status()).toBe(405);
});

test("E2E-SEC-03 injection attempts in paths and queries are rejected or inert", async ({ request }, testInfo) => {
  serverOnly(testInfo);
  for (const path of ["/api/guides/..%2f..%2fetc%2fpasswd", "/api/guides/github'%20OR%201=1--", "/g/%3Cscript%3E", "/api/runs/run_x;drop"]) {
    const res = await request.get(path);
    expect([400, 404]).toContain(res.status());
    expect(await res.text()).not.toMatch(/SQLITE|syntax error|stack/i);
  }
  const cfg = await (await request.get("/api/config")).text();
  expect(cfg).not.toMatch(/sk-ant|VISITOR_HASH_KEY|TURNSTILE_SECRET/);
});

test("E2E-SEC-04 agent-written text with markup renders as text; unsafe links are never created", async ({ page }) => {
  const guide = await (await page.request.get("/api/guides/github")).json();
  const evil = "<img src=x onerror=\"window.__xss=1\"><script>window.__xss=1</script>";
  guide.guide.summary = evil;
  guide.guide.phases[0].steps[0].title = evil;
  guide.guide.phases[0].steps[0].url = "javascript:window.__xss=1";
  guide.guide.sources[0].url = "data:text/html,<script>window.__xss=1</script>";
  await page.route("**/api/guides/github", (r) => r.fulfill(jsonBody(guide)));
  await page.goto("/g/github");
  await expect(page.locator(".lede")).toContainText("<img src=x");
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator("main script").count()).toBe(0);
  // The only images are this site's bundled provider logos (never agent-supplied URLs).
  const srcs = await page.locator("main img").evaluateAll((imgs) => imgs.map((i) => i.getAttribute("src")));
  for (const src of srcs) expect(src).toMatch(/^\/logos\/[a-z0-9-]+\.svg\?v=[\w-]{10}$/);
  expect(await page.locator('main a[href^="javascript:"], main a[href^="data:"]').count()).toBe(0);
});

test("E2E-SEC-05 external links open safely", async ({ page }) => {
  await page.goto("/g/zoom");
  await expect(page.locator(".toc")).toBeVisible();
  const links = page.locator('main a[target="_blank"]');
  const n = await links.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    expect(await links.nth(i).getAttribute("rel")).toMatch(/noopener/);
    expect(await links.nth(i).getAttribute("href")).toMatch(/^(https:\/\/|\/)/);
  }
});
