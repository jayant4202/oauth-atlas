// User journeys: search, filter, sort, comparison rows, guide navigation, progress, feedback, generation UI.
import { test, expect } from "@playwright/test";
import { watch, jsonBody } from "./helpers.js";

test.describe("library", () => {
  test("E2E-FT-01 rows show the key facts and open the guide", async ({ page }) => {
    const w = watch(page);
    await page.goto("/");
    const cards = page.locator(".row");
    await expect(cards).toHaveCount(9);
    const gh = cards.filter({ hasText: "GitHub" });
    await expect(gh.locator(".level .v")).toHaveText("Easy");
    await expect(gh.locator(".yours")).toContainText("Your time");
    await expect(gh.locator(".theirs")).toContainText("Provider’s wait");
    await expect(gh.locator(".block .v")).toHaveText("No provider review");
    await gh.click();
    await expect(page).toHaveURL(/\/g\/github$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("GitHub");
    w.assertClean();
  });

  test("E2E-FT-02 search, difficulty filter and sort update the list and the URL", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Search providers" }).fill("slack");
    await expect(page.locator(".row")).toHaveCount(1);
    await expect(page).toHaveURL(/\?q=slack/);
    await page.getByRole("searchbox", { name: "Search providers" }).fill("");
    await page.getByLabel("Difficulty", { exact: true }).selectOption("very_hard");
    await expect(page.locator(".row")).toHaveCount(2);
    await expect(page).toHaveURL(/level=very_hard/);
    await page.getByLabel("Difficulty", { exact: true }).selectOption("");
    await expect(page.getByLabel("Sort guides")).toHaveValue("easiest"); // the default
    await expect(page.locator(".row .level .v").first()).toHaveText("Easy");
    await page.getByLabel("Sort guides").selectOption("hardest");
    await expect(page.locator(".row .level .v").first()).toHaveText("Very hard");
    // State survives a reload (it lives in the URL).
    await page.reload();
    await expect(page.getByLabel("Sort guides")).toHaveValue("hardest");
  });

  test("E2E-FT-03 no match offers a clear next step", async ({ page }) => {
    await page.goto("/?q=definitely-not-a-provider");
    await expect(page.locator(".uncovered")).toContainText("No guide for definitely-not-a-provider yet");
    await expect(page.locator(".uncovered")).toContainText("Live generation is switched off right now");
    await expect(page.locator(".row")).toHaveCount(9); // the guides we do have
  });

  test("E2E-FT-04 pressing / focuses search; submitting an exact name opens its guide", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"), "keyboard shortcut is for desktop");
    await page.goto("/");
    await expect(page.locator(".row").first()).toBeVisible();
    await page.locator("body").press("/");
    await expect(page.getByRole("searchbox", { name: "Search providers" })).toBeFocused();
    await page.keyboard.type("zoom.us");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/g\/zoom$/);
  });
});

test.describe("guide", () => {
  test("E2E-FT-05 step progress is saved in the browser", async ({ page }) => {
    await page.goto("/g/github");
    const first = page.locator(".step input[type=checkbox]").first();
    await first.check();
    await expect(page.locator(".steps-head")).toContainText(/1 of \d+ steps done/);
    await page.reload();
    await expect(page.locator(".step input[type=checkbox]").first()).toBeChecked();
  });

  test("E2E-FT-06 section navigation opens and shows the section; evidence opens in place", async ({ page }) => {
    await page.goto("/g/zoom");
    await expect(page.locator("#evidence")).toBeVisible();
    const jump = page.getByLabel("Jump to a section");
    if (await jump.isVisible()) await jump.selectOption("evidence"); // phones and tablets
    else await page.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Evidence and sources" }).click();
    await expect(page).toHaveURL(/#evidence$/);
    await expect(page.locator("#evidence")).toHaveAttribute("open", "");
    await expect(page.locator("#evidence")).toBeInViewport();
    const step = page.locator(".step").nth(1);
    const evidence = step.locator(".ev-btn");
    await evidence.click();
    await expect(evidence).toHaveAttribute("aria-expanded", "true");
    await expect(step.locator(".panel .claim .ev").first()).toHaveText(/^(Tested|Sourced|Uncertain)$/);
  });

  test("E2E-FT-07 feedback is recorded once and remembered", async ({ page }) => {
    await page.goto("/g/notion");
    await page.getByRole("button", { name: "Helpful" }).click();
    await expect(page.locator(".toast")).toContainText("feedback recorded");
    await page.reload();
    await expect(page.getByRole("button", { name: "Helpful" })).toBeDisabled();
  });

  test("E2E-FT-08 Markdown export works", async ({ request }) => {
    const res = await request.get("/g/github.md");
    expect(res.ok()).toBe(true);
    expect(res.headers()["content-type"]).toContain("text/markdown");
    expect(await res.text()).toContain("# GitHub");
  });
});

test.describe("generation (mocked API: no model calls)", () => {
  const enabledConfig = { appName: "OAuth Atlas", generation: { enabled: true, reason: null, perVisitorPerDay: 3, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: false, timeoutMs: 15000 }, build: { version: "1.4.0", commit: "dev" } };

  test("E2E-FT-09 live progress streams, then the published guide opens", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabledConfig)));
    const sse = [
      ["run", { run_id: "run_abc123def456", trace_id: "0".repeat(32), slug: "github" }],
      ["step", { seq: 1, agent: "orchestrator", phase: "plan", status: "done", message: "Planned run" }],
      ["step", { seq: 2, agent: "researcher", phase: "research", status: "started", message: "Researching" }],
      ["step", { seq: 3, agent: "researcher", phase: "research", status: "done", message: "Found 12 findings", duration_ms: 1200 }],
      ["done", { slug: "github", version: 1, run_id: "run_abc123def456" }],
    ].map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
    await page.route("**/api/generate", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", headers: { "x-run-id": "run_abc123def456" }, body: sse }));
    await page.goto("/new");
    await page.getByLabel("Provider name or website").fill("Acme");
    await page.getByRole("button", { name: "Generate guide" }).click();
    await expect(page).toHaveURL(/\/g\/github$/);
    await expect(page.locator(".toast")).toContainText("Guide published");
  });

  test("E2E-FT-10 provider failure explains itself and offers retry", async ({ page }) => {
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(enabledConfig)));
    const sse = `event: run\ndata: ${JSON.stringify({ run_id: "run_x1", trace_id: "1".repeat(32) })}\n\n` +
      `event: error\ndata: ${JSON.stringify({ code: "llm_overloaded", message: "The model provider is overloaded right now.", retryable: true, refunded: true, run_id: "run_x1" })}\n\n`;
    await page.route("**/api/generate", (r) => r.fulfill({ status: 200, contentType: "text/event-stream", body: sse }));
    await page.goto("/new?q=Acme"); // a link only fills in the form (v1.4.0); the visitor starts the run
    await page.getByRole("button", { name: "Generate guide" }).click();
    await expect(page.locator(".run-status")).toContainText("overloaded");
    await expect(page.locator(".run-status")).toContainText("didn’t count toward your daily limit");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByRole("link", { name: "View run log" })).toHaveAttribute("href", "/runs/run_x1");
  });

  test("E2E-FT-11 generation off: the page explains it, shows the form switched off, and lists the guides", async ({ page }) => {
    await page.goto("/new");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Generate a guide");
    await expect(page.locator("main .notice")).toContainText("Live generation is switched off right now");
    await expect(page.getByLabel("Provider name or website")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Generate guide" })).toBeDisabled();
    await expect(page.locator(".row")).toHaveCount(9);
  });
});

test.describe("rows, logos and footer", () => {
  test("E2E-FT-12 every row shows its provider logo, and the columns line up", async ({ page }, testInfo) => {
    const w = watch(page);
    await page.goto("/");
    const cards = page.locator(".row");
    await expect(cards).toHaveCount(9);
    const logos = page.locator(".row .logo-tile img");
    await expect(logos).toHaveCount(9);
    for (let i = 0; i < 9; i++) { // logos are lazy-loaded, so bring each into view first
      await logos.nth(i).scrollIntoViewIfNeeded();
      await expect.poll(() => logos.nth(i).evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    if (!testInfo.project.name.startsWith("mobile")) {
      // Every fact starts at the same place in every row, so the eye can scan down.
      for (const col of [".level", ".yours", ".block .v", ".theirs"]) {
        const lefts = await page.locator(`.row ${col}`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().left));
        expect(Math.max(...lefts) - Math.min(...lefts), col).toBeLessThanOrEqual(1);
      }
    }
    w.assertClean();
  });

  test("E2E-FT-13 the whole row opens the guide, and nothing in it is cut off", async ({ page }) => {
    await page.goto("/");
    const row = page.locator(".row").filter({ hasText: "Microsoft 365" });
    expect(await row.locator("h2, .v").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).length)).toBe(0);
    const box = await row.boundingBox();
    await row.click({ position: { x: box.width - 12, y: box.height - 12 } }); // far from the name
    await expect(page).toHaveURL(/\/g\/microsoft-365$/);
    await expect(page.locator(".guide-head .logo-tile img")).toBeVisible();
  });

  test("E2E-FT-14 a logo that fails to load falls back to the monogram", async ({ page }) => {
    await page.route("**/logos/github.svg*", (r) => r.abort("failed"));
    await page.goto("/");
    const gh = page.locator(".row").filter({ hasText: "GitHub" });
    await expect(gh.locator(".mono")).toHaveText("G");
    await expect(gh.locator(".logo-tile")).toHaveCount(0);
  });

  test("E2E-FT-15 the footer is compact: licence, privacy and disclaimer side by side, then the version", async ({ page }) => {
    await page.goto("/about");
    const footer = page.locator("footer");
    await expect(footer).toContainText("researched by AI agents");
    await expect(footer.getByRole("link")).toHaveText(["Licence", "Privacy", "Disclaimer", /^v\d+\.\d+\.\d+/]);
    const tops = await footer.getByRole("link").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    expect((await footer.boundingBox()).height).toBeLessThanOrEqual(page.viewportSize().width >= 1200 ? 64 : 130);
    for (const name of ["Licence", "Privacy", "Disclaimer"]) {
      await footer.getByRole("link", { name }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    }
    const v = footer.locator("#build");
    await expect(v).toHaveText(/^v\d+\.\d+\.\d+/);
    await expect(v).toHaveAttribute("href", /^https:\/\/.+VERSION-HISTORY\.md$/);
    await expect(v).toHaveAttribute("target", "_blank");
    await expect(v).toHaveAttribute("rel", /noopener/);
  });
});
