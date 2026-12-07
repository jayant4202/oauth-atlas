import { describe, it, expect } from "vitest";
import { parseAppQuery, isPublicHostname, isSafeOutboundUrl, slugify } from "../src/lib/input.js";
import { safeFetch, classifyAuthorize, runProbes } from "../src/agents/prober.js";
import { loadConfig, publicConfig } from "../src/config.js";
import { redactPII } from "../src/lib/pii.js";
import { reserveRun } from "../src/lib/guard.js";

const cfg = loadConfig({});

describe("TC-IN: input validation", () => {
  it("TC-IN-01 accepts app names and websites, normalising to a slug", () => {
    expect(parseAppQuery("Asana")).toMatchObject({ ok: true, kind: "name", slug: "asana" });
    expect(parseAppQuery("https://www.airtable.com/developers")).toMatchObject({ ok: true, kind: "url", host: "www.airtable.com", slug: "airtable" });
    expect(parseAppQuery("monday.com")).toMatchObject({ ok: true, kind: "url", slug: "monday" });
    expect(slugify("Microsoft 365 (Outlook)")).toBe("microsoft-365-outlook");
  });
  it("TC-IN-02 rejects empty, oversized, markup and private/IP targets", () => {
    expect(parseAppQuery("").ok).toBe(false);
    expect(parseAppQuery("x".repeat(121)).ok).toBe(false);
    expect(parseAppQuery("<script>alert(1)</script>").ok).toBe(false);
    expect(parseAppQuery("http://localhost:8787").ok).toBe(false);
    expect(parseAppQuery("169.254.169.254").ok).toBe(false);
    expect(parseAppQuery(42).ok).toBe(false);
  });
  it("TC-IN-03 outbound URL guard blocks SSRF-style targets", () => {
    for (const bad of ["http://example.com", "https://127.0.0.1/", "https://10.0.0.1/", "https://metadata.internal/", "https://user:pw@example.com/", "https://example.com:8443/", "ftp://x.com", "https://localhost/", "https://foo.local/"]) {
      expect(isSafeOutboundUrl(bad), bad).toBe(false);
    }
    expect(isSafeOutboundUrl("https://accounts.google.com/.well-known/openid-configuration")).toBe(true);
    expect(isPublicHostname("api.slack.com")).toBe(true);
  });
});

describe("TC-PR: prober", () => {
  const res = (status, body = "", headers = {}) => new Response(body, { status, headers });

  it("TC-PR-01 refuses unsafe URLs without fetching", async () => {
    let called = false;
    const r = await safeFetch("https://127.0.0.1/", cfg, { fetchImpl: async () => { called = true; return res(200); } });
    expect(r).toMatchObject({ ok: false, error: "blocked_url" });
    expect(called).toBe(false);
  });
  it("TC-PR-02 re-checks every redirect hop (redirect to a private host is blocked)", async () => {
    const r = await safeFetch("https://docs.example-provider.com/x", cfg, { fetchImpl: async () => res(302, "", { location: "https://10.1.2.3/admin" }) });
    expect(r).toMatchObject({ ok: false, error: "blocked_url" });
  });
  it("TC-PR-03 caps the response body size", async () => {
    const big = "a".repeat(cfg.probeMaxBytes * 3);
    const r = await safeFetch("https://docs.example-provider.com/x", cfg, { fetchImpl: async () => res(200, big) });
    expect(r.body.length).toBeLessThanOrEqual(cfg.probeMaxBytes);
  });
  it("TC-PR-04 authorize classification is conservative", () => {
    expect(classifyAuthorize({ ok: true, status: 404 }).outcome).toBe("fail");
    expect(classifyAuthorize({ ok: true, status: 503 }).outcome).toBe("fail");
    expect(classifyAuthorize({ ok: true, status: 429 }).outcome).toBe("inconclusive");
    expect(classifyAuthorize({ ok: false, error: "timeout" }).outcome).toBe("fail");
    const echo = classifyAuthorize({ ok: true, status: 302, location: "https://idp.example.com/login?client_id=abc" });
    expect(echo.outcome).toBe("pass");
    expect(echo.result).toMatch(/content wasn't checked/); // echoing our own client_id is not evidence of rejection
    expect(classifyAuthorize({ ok: true, status: 400, body: '{"error":"invalid_client"}' }).result).toMatch(/refers to the invalid client/);
  });
  it("TC-PR-05 runProbes parses discovery metadata and respects the target budget", async () => {
    const fetchImpl = async (url) => {
      if (url.endsWith("/.well-known/openid-configuration")) return res(200, JSON.stringify({ issuer: "https://idp.example-provider.com", authorization_endpoint: "https://idp.example-provider.com/authorize", token_endpoint: "https://idp.example-provider.com/token", code_challenge_methods_supported: ["S256"] }));
      if (url.startsWith("https://idp.example-provider.com/authorize")) return res(400, '{"error":"invalid_client"}');
      return res(200, "<html>ok</html>");
    };
    const links = Array.from({ length: 30 }, (_, i) => ({ url: `https://docs.example-provider.com/p${i}` }));
    const out = await runProbes({ authHosts: ["idp.example-provider.com"], authorizeUrls: [], links }, { ...cfg, probeMaxTargets: 6 }, { fetchImpl });
    expect(out.metadata.code_challenge_methods_supported).toEqual(["S256"]);
    expect(out.probes.length).toBe(6);
    expect(out.probes[0]).toMatchObject({ check: "discovery", outcome: "pass" });
    expect(out.probes.find((p) => p.check === "authorize_endpoint")).toMatchObject({ outcome: "pass" });
  });
});

describe("TC-CFG / TC-PII / TC-RL", () => {
  it("TC-CFG-01 config clamps values and never exposes secrets", () => {
    const c = loadConfig({ MAX_QUERY_LENGTH: "999999", RUNS_PER_DAY_GLOBAL: "-5", ANTHROPIC_API_KEY: "sk-secret", MODEL_WRITER: "claude-sonnet-5-5" });
    expect(c.maxQueryLength).toBe(500);
    expect(c.runsPerDayGlobal).toBe(0);
    expect(c.models.writer).toBe("claude-sonnet-5-5");
    expect(JSON.stringify(c)).not.toContain("sk-secret");
    expect(JSON.stringify(publicConfig(c))).not.toContain("sk-secret");
    expect(publicConfig(loadConfig({})).generation).toMatchObject({ enabled: false, reason: "not_configured" });
  });
  it("TC-PII-01 redacts emails, phones and IPs from stored/logged text", () => {
    expect(redactPII("jane@corp.com from 203.0.113.9 call +1 415 555 0100")).toBe("[email] from [ip] call [phone]");
  });
  it("TC-RL-01 run reservation enforces global and per-visitor limits and fails closed", async () => {
    const counts = new Map();
    const repo = {
      async increment(b) { counts.set(b, (counts.get(b) || 0) + 1); return counts.get(b); },
      async decrement(b) { counts.set(b, counts.get(b) - 1); },
    };
    const c = { ...cfg, runsPerDayGlobal: 3, runsPerVisitorPerDay: 2 };
    expect((await reserveRun(repo, c, "v1")).ok).toBe(true);
    expect((await reserveRun(repo, c, "v1")).ok).toBe(true);
    expect(await reserveRun(repo, c, "v1")).toMatchObject({ ok: false, code: "visitor_limit" });
    expect((await reserveRun(repo, c, "v2")).ok).toBe(true);
    expect(await reserveRun(repo, c, "v3")).toMatchObject({ ok: false, code: "daily_limit" });
    const broken = { async increment() { throw new Error("db down"); }, async decrement() {} };
    expect(await reserveRun(broken, c, "v1")).toMatchObject({ ok: false, code: "limiter_unavailable" });
  });
});
