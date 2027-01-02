// v1.4.0: colour themes (dark default · light · system), safe /new?q= links, the "needs re-check"
// notice, the semantic-version footer and the main-area spacing fix. Runs in every browser project.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { watch, jsonBody, noHorizontalOverflow } from "./helpers.js";

const theme = (page) => page.evaluate(() => document.documentElement.getAttribute("data-theme"));
const bg = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const DARK_BG = "rgb(17, 24, 34)";
const LIGHT_BG = "rgb(245, 248, 250)";

test.describe("themes", () => {
  test("E2E-TH-01 dark is the default, with no saved choice and whatever the OS prefers", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    const w = watch(page);
    await page.goto("/");
    expect(await theme(page)).toBe("dark");
    expect(await bg(page)).toBe(DARK_BG);
    await expect(page.locator("#theme-btn")).toHaveAttribute("aria-label", "Colour theme: Dark");
    w.assertClean();
  });

  test("E2E-TH-02 choosing Light applies at once, persists, and is in place before the app script runs", async ({ page }) => {
    await page.goto("/");
    await page.locator("#theme-btn").click();
    await page.getByRole("menuitemradio", { name: "Light" }).click();
    expect(await theme(page)).toBe("light");
    expect(await bg(page)).toBe(LIGHT_BG);
    await expect(page.locator("#theme-menu")).toBeHidden();
    // Before any module script runs, /theme.js has already applied the choice (no flash of dark).
    await page.addInitScript(() => document.addEventListener("readystatechange", () => {
      if (document.readyState === "interactive") window.__themeAtParse = document.documentElement.getAttribute("data-theme");
    }, { once: true }));
    await page.reload();
    expect(await page.evaluate(() => window.__themeAtParse)).toBe("light");
    await expect(page.getByRole("menuitemradio", { name: "Light", includeHidden: true })).toHaveAttribute("aria-checked", "true");
  });

  test("E2E-TH-03 System follows the OS setting, including when it changes", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/about");
    await page.locator("#theme-btn").click();
    await page.getByRole("menuitemradio", { name: "System" }).click();
    expect(await bg(page)).toBe(DARK_BG);
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => bg(page)).toBe(LIGHT_BG);
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#f5f8fa");
  });

  test("E2E-TH-04 the theme menu works from the keyboard and returns focus", async ({ page, browserName }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"), "keyboard flow; touch is covered by TH-02");
    test.skip(browserName === "webkit", "Safari doesn't Tab-focus buttons by default; arrow keys are still covered in Chromium and Firefox");
    // Focus is read from document.activeElement: under full parallel load Chromium can report a focused
    // element as "inactive" to toBeFocused() when the headless window loses OS focus.
    const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.trim());
    // Open the menu while the library is still loading (slowed on purpose): finishing the load must
    // not pull focus out of the menu (OA-42).
    await page.route("**/api/guides", async (r) => { await new Promise((res) => setTimeout(res, 800)); await r.continue(); });
    await page.goto("/");
    await page.locator("#theme-btn").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#theme-menu")).toBeVisible();
    await expect.poll(active).toBe("Dark");
    await page.keyboard.press("ArrowDown");
    await expect.poll(active).toBe("Light");
    await expect(page.locator(".row").first()).toBeVisible();
    expect(await active()).toBe("Light");
    await page.keyboard.press("Escape");
    await expect(page.locator("#theme-menu")).toBeHidden();
    await expect.poll(active).toBe("theme-btn");
    expect(await theme(page)).toBe("dark"); // Escape doesn't change the theme
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    expect(await theme(page)).toBe("system");
  });

  for (const path of ["/", "/g/slack", "/new"]) {
    test(`E2E-A11Y-02 ${path} in the light theme has no serious or critical accessibility violations`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name.startsWith("mobile"), "desktop projects cover axe");
      await page.addInitScript(() => localStorage.setItem("oa-theme", "light"));
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      expect(await theme(page)).toBe("light");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      const bad = results.violations.filter((v) => ["serious", "critical"].includes(v.impact));
      expect(bad.map((v) => `${v.id}: ${v.nodes.length} × ${v.help}`)).toEqual([]);
      await noHorizontalOverflow(page);
    });
  }
});

test.describe("generation links and re-check notices", () => {
  const enabled = { appName: "OAuth Atlas", generation: { enabled: true, reason: null, perVisitorPerDay: 3, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: false, timeoutMs: 15000 }, build: { version: "1.4.0", commit: "dev" } };

  test("E2E-GN-01 a pasted /new?q= link fills the form but never starts a run; the Generate button in the app does", async ({ page }) => {
    let runs = 0;
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabled)));
    await page.route("**/api/generate", (r) => { runs++; return r.fulfill(jsonBody({ error: { code: "visitor_limit", message: "Limit reached for today." } }, 429)); });
    await page.goto("/new?q=Acme%20CRM");
    await expect(page.getByLabel("Provider name or website")).toHaveValue("Acme CRM");
    await page.waitForTimeout(500);
    expect(runs).toBe(0);
    await page.reload();
    await page.waitForTimeout(500);
    expect(runs).toBe(0);
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Search providers" }).fill("Totally New Provider");
    await page.keyboard.press("Enter"); // searching never starts a run
    expect(runs).toBe(0);
    await page.getByRole("link", { name: "Generate a guide for Totally New Provider" }).click();
    await expect(page.locator(".run-status")).toContainText("Limit reached");
    expect(runs).toBe(1);
  });

  test("E2E-RC-01 a guide with an open re-check shows the notice; the library row is tagged", async ({ page }) => {
    await page.route("**/api/guides/github", async (r) => {
      const res = await r.fetch();
      const body = await res.json();
      await r.fulfill(jsonBody({ ...body, recheck: { reasons: ["probe_changed", "feedback"], since: "2026-12-10T03:17:00Z" } }));
    });
    await page.route("**/api/guides", async (r) => {
      const res = await r.fetch();
      const body = await res.json();
      body.guides = body.guides.map((g) => (g.slug === "github" ? { ...g, needs_recheck: true } : g));
      await r.fulfill(jsonBody(body));
    });
    await page.goto("/");
    await expect(page.locator(".row").filter({ hasText: "GitHub" }).locator(".tag")).toHaveText("Needs re-check");
    await expect(page.locator(".row").filter({ hasText: "Slack" }).locator(".tag")).toHaveCount(0);
    await page.goto("/g/github");
    const note = page.locator(".recheck");
    await expect(note).toContainText("Needs re-check.");
    await expect(note).toContainText("live checks found");
    await expect(note).toContainText("readers reported");
  });
});

test.describe("layout and footer", () => {
  test("E2E-LY-01 content has breathing room under the header and above the footer (v1.4.0 spacing fix)", async ({ page }) => {
    await page.goto("/about");
    const pad = await page.evaluate(() => { const cs = getComputedStyle(document.getElementById("view")); return [parseFloat(cs.paddingTop), parseFloat(cs.paddingBottom)]; });
    expect(pad[0]).toBeGreaterThanOrEqual(24);
    expect(pad[1]).toBeGreaterThanOrEqual(48);
    const gap = await page.evaluate(() => document.querySelector("main h1").getBoundingClientRect().top - document.querySelector(".topbar").getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(24);
  });

  test("E2E-FT-16 the footer shows the version number only: no link, no tooltip", async ({ page }) => {
    await page.goto("/about");
    const v = page.locator("#build");
    await expect(v).toHaveText(/^v\d+\.\d+\.\d+$/);
    await expect(v).not.toHaveAttribute("title");
    await expect(v.locator("a")).toHaveCount(0);
  });
});
