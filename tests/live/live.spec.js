import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Post-deploy live suite (playwright.live.config.js): the deployed Worker in six browser/device
// profiles and on a slow network. Read-only on purpose: nothing here starts a generation run, so the
// suite never spends API credit. IDs LIVE-* are catalogued in docs/engineering/TESTING.md.

// Pause before each test so the suite stays under the per-visitor API rate limit (about 3 API calls per
// page load; 4 s apart keeps it near 45 a minute). Override with LIVE_PACE_MS.
const PACE_MS = Number(process.env.LIVE_PACE_MS ?? 4000);
test.beforeEach(async () => { if (PACE_MS > 0) await new Promise((r) => setTimeout(r, PACE_MS)); });

const ROUTES = ["/", "/g/github", "/g/google-gmail", "/g/microsoft-365", "/new", "/about", "/licence", "/privacy", "/disclaimer"];
const HEADERS = ["strict-transport-security", "content-security-policy", "x-content-type-options",
  "referrer-policy", "cross-origin-opener-policy"];

// On the custom domain, Cloudflare's edge injects a bot-detection snippet (Bot Fight Mode "JavaScript
// detections") as an inline script whose content changes on every request, so no CSP hash can allow
// it and the strict CSP blocks it. That block is expected and harmless (docs/engineering/ISSUES.md OA-26). Only
// that one violation is tolerated, and only when the snippet is actually in the page; it is reported
// as an annotation so it stays visible.
const isEdgeInjectionBlock = (t) => /Executing inline script violates|Refused to execute a script because its hash|Content-Security-Policy: The page.s settings blocked an inline script/.test(t);
const hasEdgeInjection = (page) => page.evaluate(() => [...document.scripts].some((s) => s.textContent.includes("__CF$cv$params")));

function watch(page) {
  const problems = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    // Report-only policies (Cloudflare Page Shield samples script activity this way) block nothing.
    if (m.text().startsWith("[Report Only]")) { test.info().annotations.push({ type: "report-only", description: m.text().slice(0, 160) }); return; }
    problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

async function realProblems(page, problems) {
  if (!(await hasEdgeInjection(page))) return problems;
  const rest = problems.filter((p) => !isEdgeInjectionBlock(p));
  if (rest.length !== problems.length) test.info().annotations.push({ type: "edge-injection", description: "Cloudflare bot-detection inline script blocked by CSP (expected, OA-26)" });
  return rest;
}

test.describe("every page, every browser", () => {
  for (const path of ROUTES) {
    test(`LIVE-PG-01 ${path} renders cleanly`, async ({ page }) => {
      const problems = watch(page);
      const res = await page.goto(path);
      expect(res.status()).toBe(200);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.locator("main .boot")).toHaveCount(0); // the app took over from the boot shell
      await expect(page.locator("header.topbar")).toBeVisible();
      await expect(page.locator("footer.footer #build")).toHaveText(/^v\d+\.\d+\.\d+/);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, "horizontal overflow (px)").toBeLessThanOrEqual(1);
      const real = await realProblems(page, problems);
      expect(real, real.join("\n")).toEqual([]);
    });
  }

  test("LIVE-PG-02 header, navigation and footer are identical on every page", async ({ page }) => {
    let ref;
    for (const path of ROUTES) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.locator("#build")).toHaveText(/^v\d/); // filled in once the settings arrive
      const shape = await page.evaluate(() => ({
        nav: [...document.querySelectorAll("header nav a")].map((a) => `${a.textContent.trim()} ${a.getAttribute("href")}`),
        footer: [...document.querySelectorAll("footer.footer a")].map((a) => a.textContent.trim()),
        font: getComputedStyle(document.body).fontFamily,
      }));
      ref ??= shape;
      expect(shape, path).toEqual(ref);
    }
  });
});

test.describe("library and guides", () => {
  test("LIVE-FT-01 the library lists every guide with a logo, and the columns line up", async ({ page }) => {
    await page.goto("/");
    const cards = page.locator(".row");
    await expect(cards.first()).toBeVisible();
    const n = await cards.count();
    expect(n).toBeGreaterThanOrEqual(9);
    for (const img of await page.locator(".row img").all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
    }
    const lefts = await page.locator(".row .theirs").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
    expect(Math.max(...lefts) - Math.min(...lefts), "column alignment").toBeLessThanOrEqual(1);
  });

  test("LIVE-FT-02 search finds a guide as you type, and says so when there isn't one", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("searchbox", { name: "Search providers" });
    await search.fill("slack");
    await expect(page.locator(".row")).toHaveCount(1);
    await search.fill("definitely-not-a-provider");
    await expect(page.locator(".uncovered")).toContainText("No guide for definitely-not-a-provider yet");
  });

  test("LIVE-FT-03 a guide shows steps and evidence, and its Markdown export works", async ({ page, request }) => {
    await page.goto("/g/google-gmail");
    await expect(page.locator("main h1")).toContainText(/Google/);
    await expect(page.getByText(/tested|sourced|uncertain/i).first()).toBeVisible();
    const md = await request.get("/g/google-gmail.md");
    expect(md.status()).toBe(200);
    expect(md.headers()["content-type"]).toContain("text/markdown");
    expect(await md.text()).toMatch(/^# /m);
  });

  test("LIVE-FT-04 generation is always shown, works only when it's on, and never starts by itself", async ({ page }) => {
    let generated = false;
    page.on("request", (r) => { if (r.url().includes("/api/generate")) generated = true; });
    await page.goto("/new");
    await expect(page.locator("main h1")).toBeVisible();
    const { generation } = await (await page.request.get("/api/config")).json();
    if (generation.enabled) await expect(page.getByText(/you can generate \d+ guides? a day/)).toBeVisible();
    else await expect(page.getByRole("button", { name: "Generate guide" })).toBeDisabled();
    await page.waitForTimeout(1000);
    expect(generated).toBe(false);
  });
});

test.describe("API and security (once per run)", () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== "chromium", "request-level checks run once"));

  test("LIVE-SEC-01 every page and API response sends the security headers and no cookies", async ({ request }) => {
    for (const path of [...ROUTES, "/api/health", "/api/guides"]) {
      const h = (await request.get(path)).headers();
      for (const name of HEADERS) expect(h[name], `${path} ${name}`).toBeTruthy();
      expect(h["content-security-policy"], path).toContain("frame-ancestors 'none'");
      expect(h["content-security-policy"], path).not.toMatch(/unsafe-inline|unsafe-eval/);
      expect(h["set-cookie"], `${path} sets no cookies`).toBeUndefined();
      expect(h["x-trace-id"], `${path} trace ID`).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  test("LIVE-SEC-02 health, config and guides answer; config exposes no secrets", async ({ request }) => {
    const health = await (await request.get("/api/health")).json();
    expect(health.ok).toBe(true);
    expect(health.version).toMatch(/^\d+\.\d+\.\d+$/);
    const cfgRes = await request.get("/api/config");
    const cfg = await cfgRes.text();
    expect(cfg).not.toMatch(/sk-ant|api[_-]?key|secret/i);
    const guides = await (await request.get("/api/guides")).json();
    expect((guides.guides || guides).length).toBeGreaterThanOrEqual(9);
  });

  test("LIVE-SEC-03 unsafe methods and unknown API paths are refused", async ({ request }) => {
    expect((await request.delete("/api/guides")).status()).toBe(405);
    expect((await request.get("/api/generate")).status()).toBe(405);
    expect((await request.get("/api/does-not-exist")).status()).toBe(404);
  });

  test("LIVE-A11Y-01 no serious accessibility violations on any page", async ({ page }) => {
    for (const path of ROUTES) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(r.violations.filter((v) => ["serious", "critical"].includes(v.impact)).map((v) => v.id), path).toEqual([]);
    }
  });
});

test.describe("slow network @network", () => {
  test("LIVE-NET-01 library and a guide are usable on a slow mobile connection @network", async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50 * 1024, uploadThroughput: 20 * 1024 });
    for (const path of ["/", "/g/github"]) {
      const start = Date.now();
      await page.goto(path, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await expect(page.locator("main h1").first()).toBeVisible({ timeout: 20_000 });
      expect(Date.now() - start, `${path} usable (ms)`).toBeLessThan(20_000);
    }
  });
});
