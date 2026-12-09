// Prober agent — deterministic, no LLM. It does the parts of "attempt the setup" that need no account:
//
//   discovery   GET /.well-known/openid-configuration and /.well-known/oauth-authorization-server
//               on candidate auth hosts → proves the provider publishes standard OAuth/OIDC metadata
//               and gives the real endpoints, supported grant types, PKCE methods and scopes.
//   authorize   GET the authorization endpoint with a deliberately invalid client_id → a 4xx/3xx
//               response proves the endpoint is live and shows how it reports a bad client.
//   links       GET the developer-console and documentation URLs the Researcher cited → catches dead
//               or hallucinated links before a developer clicks them.
//
// Results are recorded as `probe` evidence with outcome pass | fail | inconclusive. "pass" on a
// link means "reachable", not "content confirmed"; the guide says so. Every outbound URL goes
// through isSafeOutboundUrl() and each redirect hop is re-checked.

import { isSafeOutboundUrl } from "../lib/input.js";

const PROBE_CLIENT_ID = "oauth-atlas-probe-invalid-client";
const PROBE_REDIRECT = "https://oauth-atlas.invalid/callback";

export async function safeFetch(url, cfg, { method = "GET", maxRedirects = 3, fetchImpl = fetch } = {}) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafeOutboundUrl(current)) return { ok: false, error: "blocked_url", url: current };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), cfg.probeTimeoutMs);
    let res;
    try {
      res = await fetchImpl(current, {
        method,
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": cfg.probeUserAgent, accept: "application/json, text/html;q=0.8, */*;q=0.5" },
      });
    } catch (e) {
      clearTimeout(timer);
      return { ok: false, error: e?.name === "AbortError" ? "timeout" : "network_error", url: current };
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      clearTimeout(timer);
      try { await res.body?.cancel(); } catch { /* ignore */ }
      let next;
      try { next = new URL(res.headers.get("location"), current).toString(); } catch { return { ok: false, error: "bad_redirect", url: current }; }
      if (method === "GET" && hop === 0 && url.includes("client_id=")) {
        // For the authorize probe the first redirect IS the observation (e.g. to an error/login page).
        return { ok: true, status: res.status, url: current, location: next, body: "" };
      }
      current = next;
      continue;
    }
    // The timeout also covers reading the body, so a server that trickles bytes can't hold the probe open.
    let body;
    try { body = await readCapped(res, cfg.probeMaxBytes); } catch (e) {
      return { ok: false, error: e?.name === "AbortError" || ctrl.signal.aborted ? "timeout" : "network_error", url: current };
    } finally { clearTimeout(timer); }
    return { ok: true, status: res.status, url: current, contentType: res.headers.get("content-type") || "", body };
  }
  return { ok: false, error: "too_many_redirects", url: current };
}

async function readCapped(res, max) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  try { await reader.cancel(); } catch { /* ignore */ }
  const buf = new Uint8Array(Math.min(total, max));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, buf.length - off);
    buf.set(c.subarray(0, take), off);
    off += take;
    if (off >= buf.length) break;
  }
  return new TextDecoder().decode(buf);
}

/**
 * Interprets the authorize-endpoint probe conservatively. "pass" only means the endpoint exists and
 * handles an OAuth request: it redirected, or answered 200/400/401/403. 404/410 means the URL is
 * wrong; 5xx or no response is a failure. It never claims the provider "rejected" the client unless
 * the response says so.
 */
export function classifyAuthorize(r) {
  if (!r.ok) return { outcome: "fail", result: `No response (${r.error}).` };
  if (r.status === 404 || r.status === 410) return { outcome: "fail", result: `HTTP ${r.status}: no authorization endpoint at this URL.` };
  if (r.status >= 500) return { outcome: "fail", result: `HTTP ${r.status}: server error.` };
  if (r.status === 429) return { outcome: "inconclusive", result: "HTTP 429: rate limited; try again later." };
  let where = "";
  if (r.location) { try { where = ` and redirects to ${new URL(r.location).host}`; } catch { where = " and redirects"; } }
  const text = `${r.body || ""} ${(r.location || "").replace(/client_id=[^&]*/g, "")}`;
  const mentionsClient = /invalid[_ ]client|unauthorized_client|unknown client|invalid_request|client[^.<]{0,40}(not found|does not exist|is invalid|not valid)|app[^.<]{0,20}not found/i.test(text);
  const reaction = mentionsClient ? "; the response refers to the invalid client/request" : "; the response content wasn't checked";
  return { outcome: "pass", result: `Endpoint exists: HTTP ${r.status}${where} for a request with an unregistered client_id${reaction}.` };
}

/** Classifies a discovery-document response. Returns { outcome, result, doc? }. */
export function classifyDiscovery(r) {
  if (!r.ok) return { outcome: "fail", result: `No response (${r.error}).` };
  if (r.status !== 200) return { outcome: "fail", result: `HTTP ${r.status} — no discovery document at this path.` };
  let doc;
  try { doc = JSON.parse(r.body); } catch { return { outcome: "inconclusive", result: "200 but the body is not JSON." }; }
  if (!doc || typeof doc !== "object" || !(doc.authorization_endpoint || doc.token_endpoint)) return { outcome: "fail", result: "200 but no OAuth endpoints in the document." };
  return {
    outcome: "pass",
    doc,
    result: `Discovery document found. authorization_endpoint=${doc.authorization_endpoint || "n/a"}; PKCE=${(Array.isArray(doc.code_challenge_methods_supported) ? doc.code_challenge_methods_supported : []).join(",") || "not advertised"}.`,
  };
}

/** Classifies a link check. */
export function classifyLink(r, requested) {
  if (!r.ok) return { outcome: r.error === "blocked_url" ? "fail" : "inconclusive", result: `Not reachable (${r.error}).` };
  if (r.status < 400) {
    let moved = "";
    if (r.url !== requested) { try { moved = ` after redirect to ${new URL(r.url).host}`; } catch { moved = " after a redirect"; } }
    return { outcome: "pass", result: `Reachable: HTTP ${r.status}${moved}.` };
  }
  if (r.status === 401 || r.status === 403 || r.status === 429) return { outcome: "inconclusive", result: `HTTP ${r.status} — page exists but blocks automated access or needs sign-in.` };
  return { outcome: "fail", result: `HTTP ${r.status} — link looks broken.` };
}

/** Builds the authorize-probe URL: the endpoint plus a deliberately invalid client. */
export function authorizeProbeUrl(base, { oidc = false } = {}) {
  const u = new URL(base);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", PROBE_CLIENT_ID);
  u.searchParams.set("redirect_uri", PROBE_REDIRECT);
  u.searchParams.set("state", "probe");
  if (oidc) u.searchParams.set("scope", "openid"); // OIDC endpoints may require it
  return u.toString();
}

/**
 * Freshness job (ROADMAP N1): re-runs a published guide's stored live checks exactly as recorded
 * (same check type and target) and reports which outcomes moved between pass and fail. Moves to or
 * from "inconclusive" (rate limits, bot walls) are recorded but don't count as a change, so a flaky
 * provider doesn't flag a guide. `oidcEndpoint` (the guide's discovered authorization_endpoint) gets
 * scope=openid, exactly as the original probe did. Returns { results: [{check, target, before, after, result}], changed }.
 */
export async function reprobe(probes, cfg, { fetchImpl = fetch, limit = cfg.probeMaxTargets, oidcEndpoint = null } = {}) {
  const results = [];
  const seen = new Set();
  for (const p of probes || []) {
    if (results.length >= limit) break;
    const key = `${p?.check}|${p?.target}`;
    if (!p || seen.has(key) || !isSafeOutboundUrl(p.target)) continue;
    seen.add(key);
    let after;
    if (p.check === "discovery") after = classifyDiscovery(await safeFetch(p.target, cfg, { fetchImpl }));
    else if (p.check === "authorize_endpoint") {
      after = classifyAuthorize(await safeFetch(authorizeProbeUrl(p.target, { oidc: p.target === oidcEndpoint }), cfg, { fetchImpl }));
    } else if (p.check === "link") after = classifyLink(await safeFetch(p.target, cfg, { fetchImpl, maxRedirects: 4 }), p.target);
    else continue;
    results.push({ check: p.check, target: p.target, before: p.outcome, after: after.outcome, result: after.result });
  }
  const moved = (r) => r.before !== r.after && r.before !== "inconclusive" && r.after !== "inconclusive";
  return { results, changed: results.filter(moved) };
}

function pickMetadata(doc) {
  const keep = [
    "issuer", "authorization_endpoint", "token_endpoint", "userinfo_endpoint", "revocation_endpoint",
    "registration_endpoint", "grant_types_supported", "code_challenge_methods_supported",
    "token_endpoint_auth_methods_supported", "response_types_supported",
  ];
  const out = {};
  for (const k of keep) if (doc[k] != null) out[k] = doc[k];
  if (Array.isArray(doc.scopes_supported)) out.scopes_supported_sample = doc.scopes_supported.slice(0, 15);
  return out;
}

/**
 * Runs all probes. `targets` = { authHosts: string[], authorizeUrls: string[], links: {url,label}[] }.
 * Returns { probes: Probe[], metadata: object|null }.
 */
export async function runProbes(targets, cfg, { fetchImpl = fetch, now = () => new Date().toISOString() } = {}) {
  const probes = [];
  let metadata = null;
  const budget = { left: cfg.probeMaxTargets };
  const take = () => budget.left-- > 0;

  const hosts = [...new Set((targets.authHosts || []).map((h) => String(h).toLowerCase()))].slice(0, 4);
  for (const host of hosts) {
    for (const path of ["/.well-known/openid-configuration", "/.well-known/oauth-authorization-server"]) {
      if (!take()) break;
      const url = `https://${host}${path}`;
      const { outcome, result, doc } = classifyDiscovery(await safeFetch(url, cfg, { fetchImpl }));
      if (outcome === "pass") metadata = metadata || { source: url, ...pickMetadata(doc) };
      probes.push({ check: "discovery", target: url, result, outcome, at: now() });
      if (outcome === "pass") break; // one document per host is enough
    }
  }

  const authorizeUrls = [...new Set([...(targets.authorizeUrls || []), ...(metadata?.authorization_endpoint ? [metadata.authorization_endpoint] : [])])].slice(0, 2);
  for (const base of authorizeUrls) {
    if (!take() || !isSafeOutboundUrl(base)) continue;
    const r = await safeFetch(authorizeProbeUrl(base, { oidc: metadata?.authorization_endpoint === base }), cfg, { fetchImpl });
    const { outcome, result } = classifyAuthorize(r);
    probes.push({ check: "authorize_endpoint", target: base, result, outcome, at: now() });
  }

  const links = [];
  const seen = new Set();
  for (const l of targets.links || []) {
    if (!l?.url || seen.has(l.url)) continue;
    seen.add(l.url);
    links.push(l);
  }
  for (const l of links) {
    if (!take()) break;
    const { outcome, result } = classifyLink(await safeFetch(l.url, cfg, { fetchImpl, maxRedirects: 4 }), l.url);
    probes.push({ check: "link", target: l.url, label: l.label || null, result, outcome, at: now() });
  }
  return { probes, metadata };
}
