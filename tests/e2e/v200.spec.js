// v2.0.0 redesign: every page and state at every supported width in both themes, the two generation
// states, the main journey, old addresses, Back and Forward, and proof that no fact was dropped.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readdirSync, readFileSync } from "node:fs";
import { watch, jsonBody, noHorizontalOverflow } from "./helpers.js";

const once = (testInfo) => test.skip(testInfo.project.name !== "chromium", "sets its own sizes, so one engine is enough; pages.spec.js covers the others");
const enabled = { appName: "OAuth Atlas", generation: { enabled: true, reason: null, perVisitorPerDay: 1, turnstileSiteKey: "" }, maxQueryLength: 120, client: { errorReporting: false, timeoutMs: 15000 }, build: { version: "2.0.0", commit: "dev" } };
const sse = (events) => ({ status: 200, contentType: "text/event-stream", headers: { "x-run-id": "run_abc123" }, body: events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("") });
const step = (seq, agent, phase, status, message, duration_ms) => ({ seq, agent, phase, status, message, duration_ms });
const STEPS = [step(1, "orchestrator", "plan", "done", "Planned run"), step(2, "researcher", "research", "done", "Collected 14 findings from 9 sources", 61200), step(3, "writer", "write", "started", "Writing the guide")];
const RUN = (status, extra = {}) => ({ id: "run_abc123", target_slug: "airtable", status, tokens_input: 1000, tokens_output: 200, web_searches: 3, web_fetches: 4, trace_id: "a".repeat(32), started_at: "2026-12-20T10:00:00Z", steps: STEPS, ...extra });
const START = ["run", { run_id: "run_abc123" }];

const config = (page, cfg = enabled) => page.route("**/api/config", (r) => r.fulfill(jsonBody(cfg)));
const slackAs = (patch, headers = {}) => (page) => page.route("**/api/guides/slack*", async (r) => {
  const body = await (await r.fetch({ url: new URL("/api/guides/slack", r.request().url()).href })).json();
  await r.fulfill(jsonBody({ ...body, ...patch }, 200, headers));
});
const generate = (reply, run) => async (page) => {
  await config(page);
  await page.route("**/api/generate", (r) => r.fulfill(reply));
  if (run) await page.route("**/api/runs/**", (r) => r.fulfill(jsonBody(run)));
};
const submit = async (page) => {
  await page.getByLabel("Provider name or website").fill("Airtable");
  await page.getByRole("button", { name: "Generate guide" }).click();
};

/** Every state the interface has: [address, what the visitor must see, set-up, action]. */
const STATES = {
  library: ["/", "How hard is your OAuth approval?"],
  "library by gate": ["/?sort=gate", "Review and security assessment"],
  "no match, generation off": ["/?q=airtable", "Live generation is switched off right now"],
  "no match, generation on": ["/?q=airtable", "Generate a guide for Airtable", config],
  "guide, long": ["/g/google-gmail", "Review and security assessment"],
  "guide, long, everything open": ["/g/google-gmail", "Sources", null, async (page) => {
    await page.getByRole("button", { name: "Show every step in full" }).click();
    await page.locator("details").evaluateAll((els) => els.forEach((d) => { d.open = true; }));
  }],
  "guide, short": ["/g/github", "No provider review"],
  "guide missing": ["/g/airtable", "No guide for Airtable yet"],
  "guide flagged for re-check": ["/g/slack", "Needs re-check.", slackAs({ recheck: { reasons: ["probe_changed"], since: "2026-12-20T00:00:00Z" } })],
  "older version": ["/g/slack?version=1", "This is version 1, not the current one.", slackAs({ version: 1, versions: [{ version: 2, status: "published", origin: "generated", created_at: "2026-12-20" }, { version: 1, status: "superseded", origin: "curated", created_at: "2026-12-08" }] })],
  "offline copy": ["/g/slack", "You’re reading a copy saved on this device", slackAs({}, { "x-oa-offline": "1" })],
  "generation off": ["/new", "Live generation is switched off right now"],
  "generation on": ["/new", "Provider name or website", config],
  "run in progress": ["/runs/run_abc123", "Still running.", (page) => page.route("**/api/runs/**", (r) => r.fulfill(jsonBody(RUN("running"))))],
  "run failed": ["/new", "The guide wasn’t finished", generate(sse([START, ["step", STEPS[0]], ["error", { code: "llm_overloaded", message: "The model provider is overloaded.", retryable: true, refunded: true }]])), submit],
  "limit reached": ["/new", "Today’s limit is reached", generate(jsonBody({ error: { code: "visitor_limit", message: "Please come back tomorrow." } }, 429)), submit],
  "connection dropped": ["/new", "The connection dropped.", generate(sse([START, ...STEPS.map((s) => ["step", s])]), RUN("running")), submit],
  "run log": ["/runs/run_abc123", "Research on Airtable failed", (page) => page.route("**/api/runs/**", (r) => r.fulfill(jsonBody(RUN("failed", { error_message: "The AI model took too long." }))))],
  "how it works": ["/about", "The three evidence labels"],
  licence: ["/licence", "All rights reserved"],
  privacy: ["/privacy", "What is stored, and why"],
  disclaimer: ["/disclaimer", "No affiliation"],
  "page not found": ["/nope", "Page not found"],
  "service error": ["/", "Service hiccup", (page) => page.route("**/api/guides", (r) => r.fulfill(jsonBody({ error: { code: "internal", message: "Down" } }, 500)))],
  loading: ["/", "Loading", (page) => page.route("**/api/guides", () => {})],
};
// The supported widths, a phone on its side, and 1440 px at 200% zoom (which is a 720 px viewport).
const SIZES = [[320, 640], [375, 812], [430, 932], [768, 1024], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [844, 390], [720, 450]];

test.describe("every state, width and theme", () => {
  for (const [name, [path, text, setup, act]] of Object.entries(STATES)) {
    for (const theme of ["dark", "light"]) {
      test(`E2E-RD-01 ${name}, ${theme}: no sideways scrolling at any width, and accessible`, async ({ page }, testInfo) => {
        once(testInfo);
        await page.addInitScript((t) => localStorage.setItem("oa-theme", t), theme);
        if (setup) await setup(page);
        await page.goto(path);
        if (act) await act(page);
        await expect(page.locator("main")).toContainText(text);
        for (const [width, height] of SIZES) {
          await page.setViewportSize({ width, height });
          await noHorizontalOverflow(page);
          // Every destination is reachable: in the bar, or behind the menu button.
          expect(await page.locator("#nav a[href='/about'], #nav-btn").evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right <= innerWidth; }).length), `${width}px`).toBe(1);
        }
        // Fonts differ by device: the narrowest screen must also hold with a wide one (CI's Linux font is wider than a Mac's).
        await page.setViewportSize({ width: 320, height: 640 });
        await page.evaluate(() => document.documentElement.style.setProperty("--font", "Verdana, 'DejaVu Sans', sans-serif"));
        await noHorizontalOverflow(page);
        await page.evaluate(() => document.documentElement.style.removeProperty("--font"));
        for (const width of [375, 1280]) {
          await page.setViewportSize({ width, height: 800 });
          const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
          expect(violations.map((v) => `${width}px ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
        }
      });
    }
  }
});

test.describe("generation states", () => {
  test("E2E-RD-02 when generation is off, every page still shows it, says it's off, and nothing can start a run", async ({ page }) => {
    let started = 0;
    await page.route("**/api/generate", (r) => { started++; return r.abort(); });
    const off = { "/?q=airtable": "Generate a guide for Airtable", "/g/airtable": "Generate a guide for Airtable", "/g/slack": "Research again (switched off)", "/new": "Generate guide", "/new?q=Slack&force=1": "Generate guide" };
    for (const path of ["/", "/about", ...Object.keys(off)]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.locator("#nav a[href='/new']"), path).toHaveText("Generate a guide");
      if (off[path]) await expect(page.getByRole("button", { name: off[path] }), path).toBeDisabled();
      expect(await page.locator("main a[href^='/new'], main form:not([role=search]) :is(input, button):enabled").count(), path).toBe(0);
    }
    // Even a form sent by a script does nothing.
    await page.evaluate(() => document.querySelector("main form").requestSubmit());
    await page.waitForTimeout(300);
    expect(started).toBe(0);
  });

  test("E2E-RD-03 with no answer about generation, it counts as off, and guides still work", async ({ page }) => {
    await page.route("**/api/config", (r) => r.abort("failed"));
    await page.goto("/new");
    await expect(page.locator("main .notice")).toContainText("We couldn’t check", { timeout: 15_000 });
    await expect(page.locator(".row")).toHaveCount(9);
    await expect(page.getByRole("button", { name: "Generate guide" })).toBeDisabled();
  });

  test("E2E-RD-04 when generation is on, guides offer it as a quiet, separate action", async ({ page }) => {
    await config(page);
    await page.goto("/g/slack");
    const again = page.getByRole("link", { name: "Research this provider again" });
    await expect(again).toHaveAttribute("href", "/new?q=Slack&force=1");
    expect(await page.locator(".btn.primary:visible").count()).toBe(1); // the current step's button
    await again.click();
    await expect(page.getByLabel("Provider name or website")).toHaveValue("Slack");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Research a provider again");
  });

  test("E2E-RD-05 a run that fails on the key says it's our side, offers no retry, and generation switches off", async ({ page }) => {
    let on = true;
    await page.route("**/api/config", (r) => r.fulfill(jsonBody(on ? enabled : { ...enabled, generation: { ...enabled.generation, enabled: false, reason: "not_configured" } })));
    await page.route("**/api/generate", (r) => { on = false; return r.fulfill(sse([START, ["error", { code: "llm_auth", message: "This deployment's AI key is missing or invalid.", retryable: false, refunded: true }]])); });
    await page.goto("/new");
    await submit(page);
    await expect(page.locator(".run-status")).toContainText("The problem is on our side");
    await expect(page.locator(".run-status")).not.toContainText("key");
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await page.getByRole("link", { name: "Back to the library" }).click();
    await expect(page.locator(".row")).toHaveCount(9);
    await page.goto("/new");
    await expect(page.getByRole("button", { name: "Generate guide" })).toBeDisabled();
  });

  test("E2E-RD-06 progress shows only the steps the server reported, one row each", async ({ page }) => {
    await generate(sse([START, ["step", step(1, "researcher", "research", "started", "Reading")], ["step", step(2, "researcher", "research", "done", "Collected 14 findings", 61200)], ["step", step(3, "writer", "write", "started", "Writing")]]), RUN("running", { steps: [] }))(page);
    await page.goto("/new");
    await expect(page.locator(".run-step")).toHaveCount(0);
    await submit(page);
    await expect(page.locator(".run-step")).toHaveCount(2);
    await expect(page.locator(".run-step").first()).toHaveText(/Read the provider’s pages.*Collected 14 findings.*1 min 1 s/);
    await expect(page.locator(".run-step .spinner")).toHaveCount(1);
  });
});

test.describe("library", () => {
  test("E2E-RD-07 the search and the first guides fit on a 14-inch laptop and a phone without scrolling", async ({ page }, testInfo) => {
    once(testInfo);
    for (const [width, height, rows] of [[1512, 860, 5], [390, 760, 1]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.getByRole("searchbox")).toBeInViewport();
      await expect(page.locator(".row").nth(rows - 1)).toBeInViewport({ ratio: 1 });
    }
  });

  test("E2E-RD-08 a pasted web address finds its guide, and a filter that hides a match isn't called 'not covered'", async ({ page }) => {
    await page.goto("/");
    const search = page.getByRole("searchbox");
    await search.fill("https://api.slack.com/apps");
    await expect(page.locator(".row")).toHaveCount(1);
    await expect(page.locator(".row")).toContainText("Slack");
    await page.getByLabel("Difficulty", { exact: true }).selectOption("easy");
    await expect(page.locator(".uncovered")).toHaveText(/No guides match/);
    await page.getByRole("button", { name: "Show every difficulty" }).click();
    await expect(page.locator(".row")).toHaveCount(1);
  });

  test("E2E-RD-09 sorted by gate, guides are grouped under the gate that blocks them", async ({ page }) => {
    await page.goto("/");
    await page.getByLabel("Sort guides").selectOption("gate");
    await expect(page).toHaveURL(/sort=gate/);
    const groups = page.locator(".gate-group");
    await expect(groups).toHaveCount(5);
    await expect(groups.last()).toContainText("The provider decides who gets access to the API.");
    await expect(groups.last().locator(".row")).toContainText(["LinkedIn"]);
    await expect(page.locator(".row")).toHaveCount(9);
  });

  test("E2E-RD-10 on phones, the menu opens, reaches every page and closes", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto("/");
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("link", { name: "How it works" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How it works");
    await expect(menu).toHaveAttribute("aria-expanded", "false");
    await menu.click();
    await page.keyboard.press("Escape");
    await expect(page.locator("#nav")).toBeHidden();
    await expect(menu).toBeFocused();
  });
});

test.describe("guide", () => {
  test("E2E-RD-11 main journey: find a provider, decide, finish a step, reload, open a claim, reach its source", async ({ page }) => {
    const w = watch(page);
    await page.goto("/");
    await page.getByRole("searchbox").fill("google");
    await page.getByRole("link", { name: "Google Workspace (Gmail)" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Google Workspace (Gmail)");
    const decision = page.locator(".decision");
    for (const text of ["Review and security assessment", "Very hard", "About 4 to 40 hours", "About 3 days to 3 months", "Start without your own OAuth app"]) await expect(decision).toContainText(text);
    // The current step is open and says who does it; finishing it opens the next one.
    const steps = page.locator(".step");
    await expect(steps.first().locator(".owner")).toHaveText("You");
    await steps.first().getByRole("button", { name: "Mark as done" }).click();
    await expect(page.locator(".steps-head")).toContainText("1 of 7 steps done");
    await expect(steps.nth(1)).toHaveClass(/current/);
    await expect(steps.nth(1).locator(".step-title")).toBeFocused();
    await page.reload();
    await expect(page.locator(".steps-head")).toContainText("1 of 7 steps done");
    await expect(steps.first().getByRole("checkbox")).toBeChecked();
    // A claim opens where it is used, with its label and a working source link.
    const waiting = steps.nth(5);
    await expect(waiting.locator(".owner")).toHaveText("The provider");
    await waiting.locator(".ev-btn").click();
    await expect(waiting.locator(".claim .ev").first()).toHaveText("Sourced");
    const source = waiting.locator(".claim a").first();
    await expect(source).toHaveAttribute("href", /^https:\/\/([a-z]+\.)*google\.com\//);
    await page.context().route(/^https:\/\/(?!localhost)/, (r) => r.fulfill({ contentType: "text/html", body: "<h1>Source page</h1>" })); // no real traffic
    const [tab] = await Promise.all([page.context().waitForEvent("page"), source.click()]);
    await expect(tab.getByRole("heading")).toHaveText("Source page");
    w.assertClean();
  });

  test("E2E-RD-12 evidence and steps work from the keyboard", async ({ page }, testInfo) => {
    test.skip(!["chromium", "firefox"].includes(testInfo.project.name), "keyboard flow on desktop");
    await page.goto("/g/slack");
    const evidence = page.locator(".step").nth(1).locator(".ev-btn");
    await evidence.focus();
    await page.keyboard.press("Enter");
    await expect(evidence).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement.closest(".panel") !== null)).toBe(true); // the source link is next
    const share = page.getByRole("button", { name: "Share or save" });
    await share.focus();
    await page.keyboard.press("ArrowDown");
    for (const item of ["Copy link", "Copy as Markdown", "Download Markdown", "Print or save as PDF"]) {
      await expect(page.getByRole("menuitem", { name: item })).toBeFocused();
      await page.keyboard.press("ArrowDown");
    }
    await page.keyboard.press("Escape");
    await expect(share).toBeFocused();
  });

  test("E2E-RD-13 progress saved by earlier versions is still read, in the same format", async ({ page }) => {
    const { guide, version } = await (await page.request.get("/api/guides/slack")).json();
    const first = `${guide.phases[0].id}:${guide.phases[0].steps[0].id}`;
    await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`progress:slack:v${version}`, JSON.stringify([first])]);
    await page.goto("/g/slack");
    await expect(page.locator(".steps-head")).toContainText("1 of ");
    await page.locator(".step").nth(1).getByRole("checkbox").check();
    const saved = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), `progress:slack:v${version}`));
    expect(saved).toHaveLength(2);
    expect(saved[0]).toBe(first);
  });

  test("E2E-RD-14 a printed guide is complete: every step, section and claim, without the controls", async ({ page }) => {
    await page.goto("/g/zoom");
    await expect(page.locator(".step").first()).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
    for (const el of await page.locator(".step-detail, .later-body, #evidence .claim, .why dd").all()) await expect(el).toBeVisible();
    for (const css of [".topbar", ".rail", ".step-act", ".share", ".feedback"]) await expect(page.locator(css).first()).toBeHidden();
    await page.evaluate(() => dispatchEvent(new Event("afterprint")));
    expect(await page.locator(".later[open]").count()).toBe(0);
  });

  test("E2E-RD-15 reduced motion and forced colours are respected", async ({ page }, testInfo) => {
    once(testInfo);
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
    await page.goto("/g/slack");
    const css = await page.locator(".step .chev").first().evaluate((e) => getComputedStyle(e).transitionDuration);
    expect(css).toBe("0s");
    expect(await page.locator(".btn").first().evaluate((e) => getComputedStyle(e).borderTopStyle)).toBe("solid");
  });
});

test.describe("addresses", () => {
  test("E2E-RD-16 every old address still opens the right place", async ({ page, request }) => {
    for (const [path, selector] of [["/g/slack#steps", "#steps"], ["/g/slack#requirements", "#requirements"], ["/g/slack#scopes", "#scopes"], ["/g/slack#nuances", "#nuances"], ["/g/slack#troubleshooting", "#troubleshooting"], ["/g/slack#agent", "#agent"], ["/g/slack#evidence", "#evidence"], ["/g/slack#claim-c3", "#claim-c3"], ["/g/slack?version=1#claim-c1", "#claim-c1"]]) {
      await page.goto("/about");
      await page.goto(path);
      const target = page.locator(selector);
      await expect(target, path).toBeVisible();
      await expect(target, path).toBeInViewport();
      expect(await target.evaluate((e) => (e.closest("details") ? e.closest("details").open : true)), path).toBe(true);
    }
    expect((await request.get("/g/slack.md")).headers()["content-type"]).toContain("text/markdown");
    expect((await request.get("/new?q=x")).status()).toBe(200);
    const missing = await request.get("/nope", { headers: { accept: "text/html" } });
    expect(missing.status()).toBe(404);
    expect(await missing.text()).toContain("<!doctype html>");
  });

  test("E2E-RD-17 Back and Forward keep the search, the place on the page and the section", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox").fill("o");
    await expect(page).toHaveURL(/\?q=o$/);
    const rows = await page.locator(".row").count();
    await page.locator(".row").last().scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => scrollY);
    await page.locator(".row").last().getByRole("link").click();
    await expect(page.locator("#steps")).toBeVisible();
    const guide = page.url();
    await page.evaluate(() => { location.hash = "evidence"; });
    await expect(page.locator("#evidence")).toHaveAttribute("open", "");
    await page.goBack();
    await expect(page).toHaveURL(guide);
    await expect(page.locator("#steps")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("searchbox")).toHaveValue("o");
    await expect(page.locator(".row")).toHaveCount(rows);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(y - 2);
    await page.goForward();
    await expect(page.locator("#steps")).toBeVisible();
  });
});

test.describe("nothing was lost", () => {
  // Machine codes: shown as words (and checked by their own tests), or never shown on any version of the page.
  const CODES = new Set(["id", "slug", "claim_ids", "source_ids", "status", "kind", "check", "outcome", "owner", "required_for", "level", "type", "available", "at", "last_verified", "generated_at", "retrieved_at", "origin", "tested_by", "website", "developer_portal_url", "docs_url", "url", "_probe", "oauth_metadata", "schema_version"]);
  const strings = (v, path = "") => (typeof v === "string" ? [[path, v]] : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => (CODES.has(k) ? [] : strings(x, `${path}.${k}`))) : []);
  const flat = (s) => String(s).replace(/\s+/g, "");

  for (const file of readdirSync(new URL("../../seed/guides/", import.meta.url)).filter((f) => f.endsWith(".json"))) {
    const slug = file.slice(0, -5);
    test(`E2E-RD-18 ${slug}: every fact, claim, label and source in the guide file is on the page`, async ({ page }, testInfo) => {
      once(testInfo);
      const g = JSON.parse(readFileSync(new URL(`../../seed/guides/${file}`, import.meta.url), "utf8"));
      const served = (await (await page.request.get(`/api/guides/${slug}`)).json()).guide;
      await page.goto(`/g/${slug}`);
      await expect(page.locator("#steps")).toBeVisible();
      await page.locator(".ev-btn[aria-expanded=false]").evaluateAll((els) => els.forEach((b) => b.click()));
      const text = flat(await page.locator("main").evaluate((m) => m.textContent));
      // Left out, as in v1: internal source codes ("s1") and the machine-made titles of live-check sources.
      const facts = strings({ ...g, sources: g.sources.filter((s) => s.kind !== "probe"), probes: served.probes }).filter(([, v]) => !/^s\d+$/.test(v));
      expect(facts.length).toBeGreaterThan(60);
      expect(facts.filter(([, v]) => !text.includes(flat(v))).map(([p, v]) => `${p}: ${v.slice(0, 80)}`)).toEqual([]);
      // Claims: the label, the note and every source link, in the claim's own place.
      const name = { tested: "Tested", sourced: "Sourced", uncertain: "Uncertain" };
      for (const c of g.claims) {
        const el = page.locator(`#claim-${c.id}`);
        expect(await el.locator(".ev").textContent(), c.id).toBe(name[c.status]);
        const links = await el.locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
        for (const id of c.source_ids || []) expect(links, `${c.id} ${id}`).toContain(new URL(g.sources.find((s) => s.id === id).url).href);
      }
      const hrefs = await page.locator("main a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
      for (const s of g.sources) expect(hrefs).toContain(new URL(s.url).href);
      // Steps: who does each one, its link, and its evidence.
      const OWNER = { you: "You", agent: "An AI agent can do this", provider: "The provider" };
      for (const p of g.phases) for (const s of p.steps) {
        const li = page.locator(".step").filter({ has: page.locator(`[id="step-${p.id}-${s.id}"]`) });
        expect(await li.locator(".owner").textContent()).toBe(OWNER[s.owner]);
        expect(await li.locator(".panel .claim").count(), s.id).toBe((s.claim_ids || []).length);
        if (s.url) expect(await li.locator(".step-detail a").getAttribute("href")).toBe(new URL(s.url).href);
      }
      // The decision, the verified date and who wrote it.
      const head = await page.locator(".guide-head, .decision").allTextContents();
      expect(head.join(" ")).toMatch(/Verified .*(Curated and spot-checked|Written by agents)/);
      expect(await page.locator(".decision .pips").getAttribute("aria-label")).toBe(`${["easy", "moderate", "hard", "very_hard"].indexOf(g.difficulty.level) + 1} of 4`);
      if (g.oauth_metadata) expect(text).toContain(flat(JSON.stringify(g.oauth_metadata, null, 2)));
    });
  }
});
