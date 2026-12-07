// Error handling: provider failures become safe, typed errors; failures that aren't the visitor's
// fault give their daily run back; unsupported methods get 405.
import { describe, it, expect, beforeEach } from "vitest";
import { classifyLlmError, AgentError, runAgent, newUsage } from "../src/agents/llm.js";
import { releaseRun, reserveRun } from "../src/lib/guard.js";
import { loadConfig } from "../src/config.js";
import worker from "../src/index.js";
import { makeD1 } from "./helpers/d1.js";

const cfg = loadConfig({ USE_SERVER_FALLBACKS: "false" });
const apiErr = (status, message = "provider detail: sk-ant-secret request_id=req_123") => Object.assign(new Error(message), { status });

describe("TC-ERR: error handling", () => {
  it("TC-ERR-01 maps provider statuses to typed, visitor-safe errors", () => {
    const cases = [[401, "llm_auth", false], [403, "llm_auth", false], [429, "llm_rate_limited", true], [529, "llm_overloaded", true], [503, "llm_overloaded", true], [400, "llm_bad_request", false]];
    for (const [status, code, retryable] of cases) {
      const e = classifyLlmError(apiErr(status));
      expect(e, String(status)).toBeInstanceOf(AgentError);
      expect(e.code).toBe(code);
      expect(e.retryable).toBe(retryable);
      expect(e.ourFault).toBe(true);
      expect(e.message).not.toMatch(/sk-ant|req_123|provider detail/); // provider bodies never reach visitors
    }
    class APIConnectionTimeoutError extends Error {}
    expect(classifyLlmError(new APIConnectionTimeoutError("x")).code).toBe("llm_timeout");
    expect(classifyLlmError(new TypeError("fetch failed")).code).toBe("llm_unreachable");
    const keep = new AgentError("no_findings", "nothing");
    expect(classifyLlmError(keep)).toBe(keep);
  });

  it("TC-ERR-02 runAgent surfaces SDK exceptions as AgentErrors", async () => {
    const client = { messages: { stream: () => ({ finalMessage: async () => { throw apiErr(401); } }) } };
    await expect(runAgent(client, cfg, newUsage(), { model: "m", effort: "low", system: "s", user: "u" })).rejects.toMatchObject({ code: "llm_auth" });
  });

  it("TC-RL-02 releaseRun gives a failed run back to the visitor and the global budget", async () => {
    const counts = new Map();
    const repo = { async increment(b) { counts.set(b, (counts.get(b) || 0) + 1); return counts.get(b); }, async decrement(b) { counts.set(b, Math.max(0, (counts.get(b) || 0) - 1)); } };
    const c = { ...cfg, runsPerDayGlobal: 10, runsPerVisitorPerDay: 1 };
    expect((await reserveRun(repo, c, "v")).ok).toBe(true);
    expect((await reserveRun(repo, c, "v")).ok).toBe(false);
    expect(await releaseRun(repo, "v")).toBe(true);
    expect((await reserveRun(repo, c, "v")).ok).toBe(true);
    expect(await releaseRun({ async decrement() { throw new Error("db"); } }, "v")).toBe(false);
  });
});

describe("TC-API: methods and offline assets", () => {
  let env, ctx;
  const BASE = "https://oauth-atlas.apps.jayantgoswami.com";
  beforeEach(() => { env = { DB: makeD1(), VISITOR_HASH_KEY: "k" }; ctx = { waitUntil: () => {} }; });
  const call = (path, init) => worker.fetch(new Request(BASE + path, init), env, ctx);

  it("TC-API-12 wrong methods on known endpoints return 405 with Allow", async () => {
    const r = await call("/api/generate");
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
    const r2 = await call("/api/guides/slack", { method: "DELETE" });
    expect(r2.status).toBe(405);
    expect(r2.headers.get("allow")).toMatch(/GET/);
    expect((await call("/api/nope", { method: "DELETE" })).status).toBe(404);
  });

  it("TC-UI-04 service worker, manifest and hashed assets are served with the right caching", async () => {
    const sw = await call("/sw.js");
    expect(sw.headers.get("content-type")).toMatch(/javascript/);
    expect(sw.headers.get("cache-control")).toBe("no-cache");
    expect(sw.headers.get("content-security-policy")).toContain("worker-src 'self'");
    const mf = await call("/manifest.webmanifest");
    expect(mf.headers.get("content-type")).toMatch(/manifest\+json/);
    expect((await mf.json()).start_url).toBe("/");
    expect((await call("/app.js?v=abc")).headers.get("cache-control")).toMatch(/immutable/);
    expect((await call("/")).headers.get("cache-control")).toBe("no-cache");
  });
});
