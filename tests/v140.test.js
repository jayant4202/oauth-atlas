// v1.4.0: freshness job (N1), feedback → re-check queue (N2), per-run token budget (N3), and the
// fixes from the v1.4.0 code review (HEAD on API reads, seed upsert, probe body timeout).
import { describe, it, expect, beforeEach } from "vitest";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";
import { makeRepo } from "../src/db/repo.js";
import { loadConfig } from "../src/config.js";
import { runFreshness } from "../src/agents/freshness.js";
import { reprobe, safeFetch } from "../src/agents/prober.js";
import { runAgent, newUsage, assertBudget } from "../src/agents/llm.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = "https://oauth-atlas.apps.jayantgoswami.com";
let env, ctx, waits, repo;
const call = async (path, init = {}) => {
  const res = await worker.fetch(new Request(BASE + path, init), env, ctx);
  await Promise.all(waits.splice(0));
  return res;
};
const fb = (slug, kind, ip = "203.0.113.1") => call(`/api/guides/${slug}/feedback`, {
  method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ kind }),
});

beforeEach(() => {
  env = { DB: makeD1(), VISITOR_HASH_KEY: "test-key" };
  waits = [];
  ctx = { waitUntil: (p) => waits.push(p) };
  repo = makeRepo(env.DB);
});

/** A fetch that answers every probe like the stored results, except targets listed in `fail`. */
const fetchAll = (fail = []) => async (url) => {
  if (fail.some((f) => url.startsWith(f))) return new Response("gone", { status: 404 });
  if (url.includes("/.well-known/")) return new Response(JSON.stringify({ authorization_endpoint: "https://x.example.com/a", token_endpoint: "https://x.example.com/t" }), { status: 200 });
  if (url.includes("client_id=")) return new Response('{"error":"invalid_client"}', { status: 400 });
  return new Response("ok", { status: 200 });
};

describe("TC-FR: freshness job (N1)", () => {
  it("TC-FR-01 a live check that moves from pass to fail flags the guide; the page and library show it", async () => {
    const cfg = loadConfig({ FRESHNESS_GUIDES_PER_RUN: "25" });
    const { guide } = await repo.getGuide("github");
    const link = guide.probes.find((p) => p.check === "link" && p.outcome === "pass").target;
    const out = await runFreshness(repo, cfg, { fetchImpl: fetchAll([link]) });
    expect(out.checked).toBe(9);
    expect(out.changed).toBeGreaterThanOrEqual(1);
    const res = await (await call("/api/guides/github")).json();
    expect(res.recheck).toMatchObject({ reasons: ["probe_changed"] });
    const lib = await (await call("/api/guides")).json();
    expect(lib.guides.find((g) => g.slug === "github").needs_recheck).toBe(true);
    expect(lib.guides.find((g) => g.slug === "notion").needs_recheck).toBe(false);
    const row = env.DB.raw.prepare("SELECT outcome, probes_changed FROM freshness_checks f JOIN apps a ON a.id = f.app_id WHERE a.slug = 'github'").get();
    expect(row).toMatchObject({ outcome: "changed", probes_changed: 1 });
  });

  it("TC-FR-02 moves to or from inconclusive are not changes; a recovered guide's item is closed", async () => {
    const r = await reprobe([{ check: "link", target: "https://docs.example.com/a", outcome: "pass" }], loadConfig({}), {
      fetchImpl: async () => new Response("", { status: 429 }),
    });
    expect(r.results[0].after).toBe("inconclusive");
    expect(r.changed).toEqual([]);

    const cfg = loadConfig({ FRESHNESS_GUIDES_PER_RUN: "25" });
    const { guide } = await repo.getGuide("github");
    const link = guide.probes.find((p) => p.check === "link" && p.outcome === "pass").target;
    let t = Date.now(); // the database stamps the real time, so a fixed date fails once it has passed (OA-44)
    await runFreshness(repo, cfg, { fetchImpl: fetchAll([link]), now: () => t });
    expect((await repo.getGuide("github")).rechecks).toHaveLength(1);
    t += 8 * 86400000; // next interval: the link works again
    const out = await runFreshness(repo, cfg, { fetchImpl: fetchAll(), now: () => t });
    expect(out.recovered).toBeGreaterThanOrEqual(1);
    expect((await repo.getGuide("github")).rechecks).toHaveLength(0);
  });

  it("TC-FR-03 checks only guides that are due, a few per run, oldest first", async () => {
    const cfg = loadConfig({ FRESHNESS_GUIDES_PER_RUN: "4", FRESHNESS_INTERVAL_DAYS: "7" });
    const a = await runFreshness(repo, cfg, { fetchImpl: fetchAll() });
    const b = await runFreshness(repo, cfg, { fetchImpl: fetchAll() });
    const c = await runFreshness(repo, cfg, { fetchImpl: fetchAll() });
    const d = await runFreshness(repo, cfg, { fetchImpl: fetchAll() });
    expect([a.checked, b.checked, c.checked, d.checked]).toEqual([4, 4, 1, 0]);
    expect(new Set([...a.slugs, ...b.slugs, ...c.slugs]).size).toBe(9);
  });

  it("TC-FR-04 the probe count per guide is capped, and unsafe stored targets are never fetched", async () => {
    const seen = [];
    const r = await reprobe([
      { check: "link", target: "http://insecure.example.com/", outcome: "pass" },
      { check: "link", target: "https://169.254.169.254/latest", outcome: "pass" },
      ...Array.from({ length: 10 }, (_, i) => ({ check: "link", target: `https://docs.example.com/${i}`, outcome: "pass" })),
    ], loadConfig({}), { limit: 3, fetchImpl: async (u) => { seen.push(u); return new Response("ok"); } });
    expect(r.results).toHaveLength(3);
    expect(seen.every((u) => u.startsWith("https://docs.example.com/"))).toBe(true);
  });

  it("TC-FR-05 the cron runs the purge and the freshness job; FRESHNESS_ENABLED=false skips the job", async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = async (u) => { fetched++; return fetchAll()(String(u)); };
    try {
      await worker.scheduled({ cron: "17 3 * * *" }, { ...env, FRESHNESS_ENABLED: "false" }, ctx);
      await Promise.all(waits.splice(0));
      expect(fetched).toBe(0);
      await worker.scheduled({ cron: "17 3 * * *" }, env, ctx);
      await Promise.all(waits.splice(0));
      expect(fetched).toBeGreaterThan(0);
      expect(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM freshness_checks").get().n).toBe(3);
    } finally { globalThis.fetch = realFetch; }
  });
});

describe("TC-FB: feedback → re-check queue (N2)", () => {
  it("TC-FB-01 'wrong' or 'outdated' queues the guide at the threshold; 'helpful' doesn't", async () => {
    env.FEEDBACK_RECHECK_THRESHOLD = "1";
    expect(await (await fb("slack", "helpful")).json()).toMatchObject({ ok: true, queued: false });
    expect((await (await call("/api/guides/slack")).json()).recheck).toBeNull();
    expect(await (await fb("slack", "outdated")).json()).toMatchObject({ ok: true, queued: true });
    const g = await (await call("/api/guides/slack")).json();
    expect(g.recheck).toMatchObject({ reasons: ["feedback"] });
    await fb("slack", "wrong", "203.0.113.2");
    const items = await repo.openRechecks();
    expect(items).toHaveLength(1); // one open item per guide and reason; later reports bump its count
    expect(items[0]).toMatchObject({ slug: "slack", reason: "feedback", signal_count: 2 });
  });

  it("TC-FB-02 a higher threshold needs that many distinct visitors (the same visitor twice counts once)", async () => {
    env.FEEDBACK_RECHECK_THRESHOLD = "2";
    expect((await (await fb("zoom", "wrong")).json()).queued).toBe(false);
    expect((await (await fb("zoom", "wrong")).json()).queued).toBe(false);
    expect((await (await fb("zoom", "outdated", "198.51.100.7")).json()).queued).toBe(true);
  });

  it("TC-FB-04 by default one visitor can't put a notice on a guide, and one IPv6 network counts once", async () => {
    expect((await (await fb("zoom", "wrong", "2001:db8:1:2::1")).json()).queued).toBe(false);
    expect((await (await fb("zoom", "wrong", "2001:db8:1:2:ffff::9")).json()).queued).toBe(false);
    expect((await (await fb("zoom", "wrong", "198.51.100.7")).json()).queued).toBe(false);
    expect((await (await fb("zoom", "wrong", "198.51.100.8")).json()).queued).toBe(true);
  });

  it("TC-FB-05 feedback on an older version is kept with it and never flags the current guide", async () => {
    env.FEEDBACK_RECHECK_THRESHOLD = "1";
    const { guide } = await repo.getGuide("notion");
    await repo.publishGuide({ ...guide, meta: { ...guide.meta, origin: "generated" } }, { origin: "generated" });
    const send = (version) => call("/api/guides/notion/feedback", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "wrong", version }) });
    expect((await (await send(1)).json()).queued).toBe(false);
    expect((await send(99)).status).toBe(404);
    expect((await (await send(2)).json()).queued).toBe(true);
  });

  it("TC-ADR-01 untidy addresses, other names and missing versions lead to the right place", async () => {
    for (const [from, to] of [["/g/Slack", "/g/slack"], ["/g/slack/?version=1", "/g/slack?version=1"], ["/about/", "/about"], ["/g/gmail", "/g/google-gmail"], ["/g/gmail.md", "/g/google-gmail.md"]]) {
      const res = await call(from);
      expect([301, 302]).toContain(res.status);
      expect(res.headers.get("location")).toBe(to);
    }
    const page = await (await call("/g/slack")).text();
    expect(page).toContain("<title>Slack OAuth app setup — OAuth Atlas</title>");
    expect((await (await call("/api/guides/slack?version=99")).json()).error.code).toBe("version_not_found");
    expect((await call("/g/slack.md?version=99")).status).toBe(404);
  });

  it("TC-FB-03 publishing a new version resolves the guide's open items and clears the notice", async () => {
    env.FEEDBACK_RECHECK_THRESHOLD = "1";
    await fb("notion", "wrong");
    const { guide } = await repo.getGuide("notion");
    await repo.publishGuide({ ...guide, meta: { ...guide.meta, origin: "generated" } }, { origin: "generated" });
    const g = await (await call("/api/guides/notion")).json();
    expect(g.version).toBe(2);
    expect(g.recheck).toBeNull();
    expect(env.DB.raw.prepare("SELECT resolution FROM recheck_queue").get().resolution).toBe("republished");
  });
});

describe("TC-BUD: per-run token budget (N3)", () => {
  const cfg = loadConfig({ RUN_TOKEN_BUDGET: "20000", USE_SERVER_FALLBACKS: "false", MAX_OUTPUT_TOKENS: "16000" });
  const clientReturning = (usage, calls) => {
    const stream = (params) => ({ finalMessage: async () => { calls.push(params); return { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage }; } });
    return { messages: { stream }, beta: { messages: { stream } } };
  };

  it("TC-BUD-01 stops before the next model call once the budget is used, and the error refunds the visitor", async () => {
    const usage = newUsage();
    const calls = [];
    const client = clientReturning({ input_tokens: 15000, output_tokens: 6000 }, calls);
    await runAgent(client, cfg, usage, { model: "m", effort: "low", system: "s", user: "u" });
    await expect(runAgent(client, cfg, usage, { model: "m", effort: "low", system: "s", user: "u" }))
      .rejects.toMatchObject({ code: "budget_exceeded", ourFault: true });
    expect(calls).toHaveLength(1);
  });

  it("TC-BUD-02 never asks the model for more output than the budget has left (floor 1024)", async () => {
    const usage = { ...newUsage(), input_tokens: 15000 };
    const calls = [];
    await runAgent(clientReturning({ input_tokens: 1, output_tokens: 1 }, calls), cfg, usage, { model: "m", effort: "low", system: "s", user: "u" });
    expect(calls[0].max_tokens).toBe(5000);
    const nearly = { ...newUsage(), input_tokens: 19900 };
    await runAgent(clientReturning({ input_tokens: 1, output_tokens: 1 }, calls), cfg, nearly, { model: "m", effort: "low", system: "s", user: "u" });
    expect(calls[1].max_tokens).toBe(1024);
  });

  it("TC-BUD-03 the budget is clamped to a safe range and can't be switched off by a bad value", () => {
    expect(loadConfig({}).runTokenBudget).toBe(500000);
    expect(loadConfig({ RUN_TOKEN_BUDGET: "0" }).runTokenBudget).toBe(20000);
    expect(loadConfig({ RUN_TOKEN_BUDGET: "999999999" }).runTokenBudget).toBe(5000000);
    expect(loadConfig({ RUN_TOKEN_BUDGET: "lots" }).runTokenBudget).toBe(500000);
    expect(() => assertBudget(loadConfig({}), { input_tokens: 499999, output_tokens: 1 })).toThrow(/cost limit/);
  });
});

describe("TC-FIX: v1.4.0 review fixes", () => {
  it("TC-FIX-01 HEAD works on every API read that advertises it in Allow", async () => {
    for (const path of ["/api/health", "/api/config", "/api/guides", "/api/guides/github"]) {
      const res = await call(path, { method: "HEAD" });
      expect(res.status, path).toBe(200);
    }
  });

  it("TC-FIX-02 re-running the seed keeps feedback and re-check items, and never unpublishes a newer version", async () => {
    await fb("github", "wrong");
    const { guide } = await repo.getGuide("github");
    await repo.publishGuide({ ...guide, meta: { ...guide.meta, origin: "generated" } }, { origin: "generated" });
    env.DB.raw.exec(readFileSync(fileURLToPath(new URL("../seed/seed.sql", import.meta.url)), "utf8"));
    expect(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM feedback").get().n).toBe(1);
    const g = await repo.getGuide("github");
    expect(g.version).toBe(2); // the generated v2 stays published
    expect(g.versions.find((v) => v.version === 1).status).toBe("superseded");
  });

  it("TC-FIX-03 a withdrawn version is never served, even by explicit version number", async () => {
    env.DB.raw.exec("UPDATE guide_versions SET status = 'withdrawn' WHERE id = 'gv_seed_zoom_1'");
    expect((await call("/api/guides/zoom?version=1")).status).toBe(404);
    expect((await call("/api/guides/zoom")).status).toBe(404);
  });

  it("TC-FIX-04 the probe timeout also covers a body that trickles in", async () => {
    const cfg = loadConfig({ PROBE_TIMEOUT_MS: "1000" });
    const slowBody = (signal) => new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode("x")); },
      pull() { return new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))); },
    });
    const t0 = Date.now();
    const r = await safeFetch("https://slow.example.com/", cfg, { fetchImpl: async (_u, init) => new Response(slowBody(init.signal), { status: 200 }) });
    expect(r).toMatchObject({ ok: false, error: "timeout" });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe("TC-LOGO: logos for promoted guides (N4)", () => {
  it("TC-LOGO-06 every bundled logo has a SOURCES row with an allowed licence, and every row has a file", async () => {
    const { parseLogoSources, checkLogoSources } = await import("../scripts/logo-check.mjs");
    const { readdirSync } = await import("node:fs");
    const md = readFileSync(fileURLToPath(new URL("../public/logos/SOURCES.md", import.meta.url)), "utf8");
    const files = readdirSync(fileURLToPath(new URL("../public/logos/", import.meta.url))).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4));
    expect(checkLogoSources(files, parseLogoSources(md))).toEqual([]);
    const rows = parseLogoSources("| a |x| MIT |\n|---|---|---|\n| b | y | Proprietary |\n");
    expect(checkLogoSources(["a", "b", "c"], rows)).toEqual([
      'b: licence "Proprietary" is not in the allowed list (MIT, CC0-1.0, Public domain, Apache-2.0, CC-BY-4.0)',
      "c.svg has no row in public/logos/SOURCES.md",
    ]);
    expect(checkLogoSources([], rows)).toContain("SOURCES.md lists a but public/logos/a.svg doesn't exist");
  });

  it("TC-LOGO-07 logo:add refuses unsafe files and unclear licences without writing anything", async () => {
    const { spawnSync } = await import("node:child_process");
    const { writeFileSync, mkdtempSync, existsSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(`${tmpdir()}/logo-`);
    writeFileSync(`${dir}/ok.svg`, '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
    writeFileSync(`${dir}/bad.svg`, '<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>');
    const run = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/add-logo.mjs", import.meta.url)), ...a], { encoding: "utf8" });
    expect(run("acme-test", `${dir}/ok.svg`, "--source", "Example", "--licence", "Proprietary").status).toBe(1);
    expect(run("acme-test", `${dir}/bad.svg`, "--source", "Example", "--licence", "MIT").stderr).toMatch(/script/);
    expect(run("Acme Test", `${dir}/ok.svg`, "--source", "Example", "--licence", "MIT").status).toBe(1);
    expect(existsSync(fileURLToPath(new URL("../public/logos/acme-test.svg", import.meta.url)))).toBe(false);
  });
});

describe("TC-MIG: deploying before migration 0002 is safe (OA-25)", () => {
  it("TC-MIG-01 library, guide pages, feedback and publishing keep working without the v1.4.0 tables", async () => {
    env.DB.raw.exec("DROP TABLE recheck_queue; DROP TABLE freshness_checks;");
    const lib = await call("/api/guides");
    expect(lib.status).toBe(200);
    expect((await lib.json()).guides.every((g) => g.needs_recheck === false)).toBe(true);
    const g = await call("/api/guides/slack");
    expect(g.status).toBe(200);
    expect((await g.json()).recheck).toBeNull();
    const f = await fb("slack", "wrong");
    expect(f.status).toBe(201);
    expect((await f.json()).queued).toBe(false);
    const { guide } = await repo.getGuide("slack");
    await expect(repo.publishGuide({ ...guide, meta: { ...guide.meta, origin: "generated" } }, { origin: "generated" })).resolves.toMatchObject({ version: 2 });
  });
});

describe("TC-LOGO-08: logo:add --force replaces exactly one SOURCES row (CodeQL #2)", () => {
  it("TC-LOGO-08 replacing a logo keeps one row for that slug and leaves look-alike slugs alone", async () => {
    const { spawnSync } = await import("node:child_process");
    const { mkdtempSync, cpSync, readFileSync, writeFileSync, mkdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const root = mkdtempSync(join(tmpdir(), "logo-"));
    mkdirSync(join(root, "scripts")); mkdirSync(join(root, "public"));
    cpSync(fileURLToPath(new URL("../scripts", import.meta.url)), join(root, "scripts"), { recursive: true });
    cpSync(fileURLToPath(new URL("../public/logos", import.meta.url)), join(root, "public/logos"), { recursive: true });
    const svg = join(root, "x.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>');
    const run = (...a) => spawnSync(process.execPath, [join(root, "scripts/add-logo.mjs"), ...a], { encoding: "utf8" });
    expect(run("acme", svg, "--source", "Test A", "--licence", "MIT").status).toBe(0);
    expect(run("acme-crm", svg, "--source", "Test B", "--licence", "MIT").status).toBe(0);
    expect(run("acme", svg, "--source", "Test C", "--licence", "CC0-1.0", "--force").status).toBe(0);
    const rows = readFileSync(join(root, "public/logos/SOURCES.md"), "utf8").split("\n").filter((l) => /^\|\s*acme/.test(l));
    expect(rows).toEqual(["| acme | Test C | CC0-1.0 |", "| acme-crm | Test B | MIT |"]);
  });
});
