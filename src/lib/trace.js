// Request tracing: W3C Trace Context IDs + one structured JSON log line per event.
// Adapted from the portfolio's lib/edge/trace.js so logs from every jayantgoswami.com property share
// one shape. Logs go to console (Workers Logs / `wrangler tail`); request summaries are also stored
// in D1 `request_log` (see src/db/repo.js) so they can be queried later. See docs/engineering/OBSERVABILITY.md.
//
// Privacy: no IP addresses, cookies, query strings or request bodies are logged. Every line passes
// through redactDeep() as a last line of defence.

import { redactDeep } from "./pii.js";

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE = "0".repeat(32);
const ZERO_SPAN = "0".repeat(16);

export function randomHex(bytes) {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (const b of buf) out += b.toString(16).padStart(2, "0");
  return out;
}

/** Continues the caller's trace if it sent a valid `traceparent`, otherwise starts a new one. */
export function startTrace(request) {
  const m = TRACEPARENT.exec((request.headers.get("traceparent") || "").trim().toLowerCase());
  const valid = m && m[1] !== ZERO_TRACE && m[2] !== ZERO_SPAN;
  const traceId = valid ? m[1] : randomHex(16);
  const spanId = randomHex(8);
  return { traceId, spanId, parentSpanId: valid ? m[2] : null, traceparent: `00-${traceId}-${spanId}-01` };
}

/** A child span inside the same trace (used for each agent step). */
export function childSpan(trace) {
  return { traceId: trace.traceId, spanId: randomHex(8), parentSpanId: trace.spanId };
}

export function clean(value, max = 200) {
  if (value == null) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(value).replace(/[\u0000-\u001f\u007f]/g, " ");
  return s.length > max ? s.slice(0, max) + "…" : s;
}

export function clientClass(ua) {
  if (!ua) return "unknown";
  if (/bot|crawl|spider|slurp|fetch|curl|wget|python|httpclient|headless/i.test(ua)) return "bot";
  if (/mozilla|safari|chrome|firefox|edg/i.test(ua)) return "browser";
  return "other";
}

export function requestFields(request, url, trace) {
  const cf = request.cf || {};
  return {
    trace_id: trace.traceId,
    span_id: trace.spanId,
    parent_span_id: trace.parentSpanId,
    cf_ray: clean(request.headers.get("cf-ray"), 40),
    method: request.method,
    path: clean(url.pathname, 200),
    has_query: url.search.length > 1,
    client: clientClass(request.headers.get("user-agent")),
    colo: cf.colo || null,
    country: cf.country || null,
  };
}

/** Writes one structured log line. Logging must never break a request. */
export function log(level, event, fields = {}) {
  try {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...redactDeep(fields) });
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  } catch {
    /* never throw from logging */
  }
}
