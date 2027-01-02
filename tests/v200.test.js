// v2.0.0: the model key check (OA-13), the page-not-found page, and static checks on the redesigned UI.
// No test here calls a model or the network. Each maps to an ID in docs/engineering/TESTING.md.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";
import { makeRepo } from "../src/db/repo.js";
import { loadConfig } from "../src/config.js";
import { checkKey, keyUsable } from "../src/agents/keycheck.js";
import { ASSETS } from "../src/generated/assets.js";

const BASE = "https://oauth-atlas.apps.jayantgoswami.com", HOUR = 3600000;
let env, ctx, waits, repo;
const call = async (path, init = {}) => { const r = await worker.fetch(new Request(BASE + path, init), env, ctx); await Promise.all(waits.splice(0)); return r; };
const generation = async () => (await (await call("/api/config")).json()).generation;
const ask = () => new Request(`${BASE}/api/generate`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ query: "Airtable" }) });
/** Not awaited through call(): a live run's work only ends once its stream is read. */
const askForRun = () => worker.fetch(ask(), env, ctx);
const row = () => env.DB.raw.prepare("SELECT * FROM service_status").get();
/** A stand-in for the SDK client that answers with a token count, or throws an error with this HTTP status. */
const client = (status, calls = []) => ({ messages: { countTokens: async (p, o) => { calls.push([p, o]); if (status) throw Object.assign(new Error("no"), { status }); return { input_tokens: 1 }; } } });
/** Replaces fetch, which the SDK uses, so the whole path from the Worker to the API is exercised. */
async function withApi(answer, fn) {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (u, init) => { seen.push(String(u?.url || u)); return answer(u, init); };
  try { return await fn(seen); } finally { globalThis.fetch = real; }
}
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const INVALID = { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } };

beforeEach(() => {
  env = { DB: makeD1(), VISITOR_HASH_KEY: "test-key", ANTHROPIC_API_KEY: "test-value", FRESHNESS_ENABLED: "false" };
  waits = []; ctx = { waitUntil: (p) => waits.push(p) }; repo = makeRepo(env.DB);
});

describe("TC-KEY: is the model key usable? (OA-13)", () => {
  it("TC-KEY-01 an invalid key is noticed by the first visit, and generation is unavailable from the start", async () => {
    await withApi(reply(401, INVALID), async (seen) => {
      expect(await generation()).toMatchObject({ enabled: false, reason: "not_configured" }); // nobody has checked yet: closed
      expect(seen).toEqual(["https://api.anthropic.com/v1/messages/count_tokens"]); // the free endpoint, once
      expect(row()).toMatchObject({ status: "failed", reason: "llm_auth", last_ok_at: null });
      expect(await generation()).toMatchObject({ enabled: false, reason: "not_configured" });
      const res = await askForRun();
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("not_configured");
      expect(seen).toHaveLength(1); // no second check, no model call
      expect(env.DB.raw.prepare("SELECT COUNT(*) AS n FROM generation_runs").get().n).toBe(0);
    });
  });

  it("TC-KEY-02 a valid key makes generation available, and the API answers in the shape it always had", async () => {
    await withApi(reply(200, { input_tokens: 1 }), async () => {
      await generation();
      expect(await generation()).toEqual({ enabled: true, reason: null, perVisitorPerDay: 5, turnstileSiteKey: "" });
    });
  });

  it("TC-KEY-03 many visitors at once cause one check", async () => {
    await withApi(reply(200, { input_tokens: 1 }), async (seen) => {
      await Promise.all(Array.from({ length: 12 }, () => worker.fetch(new Request(`${BASE}/api/config`), env, ctx)));
      await Promise.all(waits.splice(0));
      expect(seen).toHaveLength(1);
    });
  });

  it("TC-KEY-04 checks daily while the key works and hourly while it doesn't", async () => {
    const cfg = loadConfig(env), calls = [], t0 = Date.now(), at = (h, s) => checkKey(env, cfg, repo, { client: client(s, calls), now: () => t0 + h * HOUR });
    expect((await at(0)).checked).toBe(true);
    expect((await at(23)).checked).toBe(false);
    expect(await at(24, 401)).toMatchObject({ checked: true, status: "failed", code: "llm_auth" });
    expect((await at(24.5)).checked).toBe(false);
    expect(await at(25)).toMatchObject({ checked: true, status: "ok" }); // the owner replaced the key
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual([{ model: cfg.models.writer, messages: [{ role: "user", content: "ping" }] }, { timeout: 10000, maxRetries: 0 }]);
  });

  it("TC-KEY-05 an outage at the model provider keeps the last good answer for the grace period, then closes", async () => {
    const cfg = loadConfig(env), t0 = Date.now();
    await checkKey(env, cfg, repo, { client: client(), now: () => t0 });
    for (const [h, status] of [[24, 529], [25, 500], [47, 429]]) {
      expect((await checkKey(env, cfg, repo, { client: client(status), now: () => t0 + h * HOUR })).status).toBe("inconclusive");
      expect(keyUsable(cfg, await repo.serviceStatus("model_key"), t0 + h * HOUR), `${h} h`).toBe(true);
    }
    expect(keyUsable(cfg, await repo.serviceStatus("model_key"), t0 + 48 * HOUR)).toBe(false);
  });

  it("TC-KEY-06 a run that fails because of the key makes generation unavailable at once", async () => {
    await repo.recordServiceStatus("model_key", { status: "ok", at: new Date().toISOString() });
    await withApi(reply(401, INVALID), async () => {
      const res = await askForRun();
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('"code":"llm_auth"');
      await Promise.all(waits.splice(0));
    });
    expect(row()).toMatchObject({ status: "failed", reason: "llm_auth" });
    expect(await generation()).toMatchObject({ enabled: false, reason: "not_configured" });
  });

  it("TC-KEY-07 the daily cron runs the check; without a key, or with generation switched off, nothing is sent", async () => {
    const cron = async () => { await worker.scheduled({ cron: "17 3 * * *" }, env, ctx); await Promise.all(waits.splice(0)); };
    await withApi(reply(200, { input_tokens: 1 }), async (seen) => {
      env.GENERATION_ENABLED = "false"; await cron();
      expect(await generation()).toMatchObject({ enabled: false, reason: "disabled_by_operator" });
      env.GENERATION_ENABLED = "true"; const key = env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_API_KEY; await cron();
      expect(seen).toEqual([]);
      env.ANTHROPIC_API_KEY = key; await cron();
      expect(seen).toHaveLength(1);
      expect(row().status).toBe("ok");
    });
  });

  it("TC-KEY-08 before migration 0003 has run, the site works, generation stays off and nothing is sent", async () => {
    env.DB.raw.exec("DROP TABLE service_status");
    await withApi(reply(200, { input_tokens: 1 }), async (seen) => {
      expect(await generation()).toMatchObject({ enabled: false, reason: "not_configured" });
      expect((await askForRun()).status).toBe(503);
      expect((await call("/api/guides")).status).toBe(200);
      expect(seen).toEqual([]);
    });
  });

  it("TC-KEY-09 the settings are clamped, and switching the check off goes back to trusting any key", async () => {
    const c = loadConfig({ KEY_CHECK_INTERVAL_HOURS: "0", KEY_CHECK_RETRY_MINUTES: "1", KEY_CHECK_GRACE_HOURS: "99999", KEY_CHECK_TIMEOUT_MS: "x" });
    expect([c.keyCheckIntervalHours, c.keyCheckRetryMinutes, c.keyCheckGraceHours, c.keyCheckTimeoutMs]).toEqual([1, 10, 336, 10000]);
    env.KEY_CHECK_ENABLED = "false";
    await withApi(reply(500, {}), async (seen) => { expect((await generation()).enabled).toBe(true); expect(seen).toEqual([]); });
  });

  it("TC-KEY-10 the stored row holds no key, nor anything derived from one", async () => {
    await withApi(reply(401, INVALID), () => generation());
    expect(Object.keys(row()).sort()).toEqual(["attempted_at", "id", "last_ok_at", "reason", "status", "updated_at"]);
    expect(JSON.stringify(row())).not.toContain(env.ANTHROPIC_API_KEY);
  });
});

describe("TC-NF: page not found", () => {
  it("TC-NF-01 a browser gets the site's own page with status 404; other clients still get JSON", async () => {
    const page = await call("/no-such-page", { headers: { accept: "text/html,application/xhtml+xml" } });
    expect(page.status).toBe(404);
    expect(page.headers.get("content-type")).toMatch(/text\/html/);
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(await page.text()).toBe(ASSETS["/index.html"].body);
    const other = await call("/no-such-page");
    expect(other.status).toBe(404);
    expect((await other.json()).error.code).toBe("not_found");
    expect((await call("/api/no-such", { headers: { accept: "text/html" } })).headers.get("content-type")).toMatch(/json/);
  });
});

describe("TC-DS: design rules that a stylesheet can break silently", () => {
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8"), app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  it("TC-DS-01 no gradients, all-caps labels, coloured left borders or remote files", () => {
    expect(css).not.toMatch(/gradient\(|text-transform:\s*uppercase|border-left:[^;]*var\(--accent\)|@import|url\("?(https?:)?\/\//);
  });
  it("TC-DS-02 only three evidence labels exist, each explained in words", () => {
    for (const s of ["tested", "sourced", "uncertain"]) expect(app).toMatch(new RegExp(`${s}: \\["[A-Z][a-z]+", "[^"]{20,}"\\]`));
  });
  it("TC-DS-03 the saved pages have a new name, so old and new files don't mix; saved guides keep theirs", () => {
    expect(ASSETS["/sw.js"].body).toMatch(/SHELL = "oa-shell-v4"/);
    expect(ASSETS["/sw.js"].body).toMatch(/DATA = "oa-data-v3"/);
  });
});
