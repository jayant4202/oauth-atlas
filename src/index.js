// OAuth Atlas — Cloudflare Worker entry point (router, tracing, request logging, SSE for live runs).

import { loadConfig, publicConfig } from "./config.js";
import { makeRepo } from "./db/repo.js";
import { json, problem, readJson, securityHeaders, withHeaders, isSameOrigin } from "./lib/http.js";
import { startTrace, childSpan, requestFields, log } from "./lib/trace.js";
import { parseAppQuery, slugify } from "./lib/input.js";
import { visitorHash, checkApiRate, reserveRun, releaseRun, verifyTurnstile } from "./lib/guard.js";
import { toMarkdown } from "./lib/markdown.js";
import { runPipeline } from "./agents/orchestrator.js";
import { runFreshness } from "./agents/freshness.js";
import { AgentError, classifyLlmError } from "./agents/llm.js";
import { checkKey, keyCheckDue, keyUsable, readKeyStatus } from "./agents/keycheck.js";
import { ALIASES, aliasFor } from "./aliases.js";
import { ASSETS } from "./generated/assets.js";
import { LOGOS } from "./generated/logos.js";
import { BUILD } from "./generated/build.js";
import { redactPII } from "./lib/pii.js";

const SPA_ROUTES = [/^\/$/, /^\/new$/, /^\/(about|licence|privacy|disclaimer)$/, /^\/runs\/run_[a-z0-9]{1,40}$/];

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const trace = startTrace(request);
    const cfg = loadConfig(env);
    const repo = makeRepo(env.DB);
    const state = { route: "unknown", visitor: null, errorCode: null };

    let response;
    try {
      response = await route(request, url, env, ctx, cfg, repo, trace, state);
    } catch (e) {
      // Storage failures are transient: say so, and tell clients when to retry (they back off).
      const storage = /\bD1_|SQLITE|database|storage|network connection lost|timed? ?out/i.test(`${e?.name} ${e?.message}`);
      state.errorCode = storage ? "storage_unavailable" : "internal";
      log("error", "unhandled", { trace_id: trace.traceId, code: state.errorCode, message: e?.message, stack: e?.stack?.slice(0, 500) });
      response = storage
        ? problem(503, "storage_unavailable", `The service is temporarily unavailable. Please try again in a moment. Reference: ${trace.traceId}`, { retryable: true }, { "retry-after": "5" })
        : problem(500, "internal", `Something went wrong. Reference: ${trace.traceId}`);
    }
    response = withHeaders(response, { ...securityHeaders({ turnstile: cfg.requireTurnstile, upgradeInsecure: cfg.environment === "production", webAnalytics: cfg.webAnalytics }), traceparent: trace.traceparent, "x-trace-id": trace.traceId });

    const fields = { ...requestFields(request, url, trace), route: state.route, status: response.status, duration_ms: Date.now() - started, visitor_hash: state.visitor, error_code: state.errorCode };
    log(response.status >= 500 ? "error" : "info", "request", fields);
    if (cfg.requestLogEnabled && env.DB) {
      ctx.waitUntil(repo.logRequest(fields).catch((e) => log("warn", "request_log_failed", { message: e?.message })));
    }
    return response;
  },

  // Daily cron (wrangler.jsonc → triggers): retention purge, the model key check (OA-13), then the
  // freshness job (N1). Each job logs its own outcome; one failing never stops the others.
  async scheduled(_event, env, ctx) {
    const cfg = loadConfig(env);
    const repo = makeRepo(env.DB);
    ctx.waitUntil((async () => {
      await repo.purge(cfg.requestLogRetentionDays).then(
        () => log("info", "purge_done", {}),
        (e) => log("error", "purge_failed", { message: e?.message }),
      );
      await checkKey(env, cfg, repo).catch((e) => log("error", "key_check_failed", { message: e?.message }));
      if (!cfg.freshnessEnabled) return log("info", "freshness_skipped", { reason: "disabled" });
      await runFreshness(repo, cfg).then(
        (r) => log("info", "freshness_done", r),
        (e) => log("error", "freshness_failed", { message: e?.message }),
      );
    })());
  },
};

async function route(request, url, env, ctx, cfg, repo, trace, state) {
  const { pathname } = url;
  const method = request.method;

  // Static shell and assets
  if (method === "GET" || method === "HEAD") {
    const tidy = tidyPath(pathname);
    if (tidy) { state.route = "redirect"; return redirect(301, tidy + url.search); }
    const page = /^\/g\/([a-z0-9-]{1,60})$/.exec(pathname);
    if (page) {
      state.route = "page";
      // The page works without this lookup, so a storage problem never blocks it.
      const head = await repo.guideHead(page[1]).catch((e) => { log("warn", "guide_head_failed", { trace_id: trace.traceId, message: e?.message }); return undefined; });
      if (head === null && aliasFor(page[1])) return redirect(302, `/g/${aliasFor(page[1])}${url.search}`);
      return head ? guidePage(head, page[1], request) : asset("/index.html", request);
    }
    if (SPA_ROUTES.some((re) => re.test(pathname))) { state.route = "page"; return asset("/index.html", request); }
    if (ASSETS[pathname]) { state.route = "asset"; return asset(pathname, request); }
    const md = /^\/g\/([a-z0-9-]{1,60})\.md$/.exec(pathname);
    if (md) {
      state.route = "guide_md";
      const version = versionParam(url);
      const row = await repo.getGuide(md[1], version);
      if (!row && aliasFor(md[1])) return redirect(302, `/g/${aliasFor(md[1])}.md${url.search}`);
      if (!row) return noGuide(repo, md[1], version);
      const old = row.status !== "published";
      return new Response(toMarkdown(row.guide, { url: `${url.origin}/g/${md[1]}${old ? `?version=${row.version}` : ""}`, version: row.version, old }), {
        headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300", "content-disposition": `inline; filename="${md[1]}-oauth-guide.md"` },
      });
    }
  }
  if (!pathname.startsWith("/api/")) {
    state.route = "not_found";
    // Someone who mistypes an address gets the site's own "page not found"; everything else gets JSON.
    const wantsPage = (method === "GET" || method === "HEAD") && (request.headers.get("accept") || "").includes("text/html");
    return wantsPage ? new Response(asset("/index.html", request).body, { status: 404, headers: { "content-type": ASSETS["/index.html"].type, "cache-control": "no-cache" } }) : problem(404, "not_found", "Not found.");
  }

  state.visitor = await visitorHash(request, env);
  if (!(await checkApiRate(repo, cfg, state.visitor))) {
    state.route = "rate_limited"; state.errorCode = "rate_limited";
    return problem(429, "rate_limited", "Too many requests. Slow down a little.", {}, { "retry-after": "60" });
  }

  const read = method === "GET" || method === "HEAD"; // HEAD is answered like GET (the runtime drops the body)
  if (read && pathname === "/api/health") { state.route = "health"; return json({ ok: true, version: BUILD.version, commit: BUILD.commit, trace_id: trace.traceId }); }
  if (read && pathname === "/api/config") {
    state.route = "config";
    const key = cfg.generationEnabled && cfg.hasAnthropicKey ? await readKeyStatus(repo) : null;
    if (keyCheckDue(cfg, key)) ctx.waitUntil(checkKey(env, cfg, repo).catch((e) => log("warn", "key_check_failed", { trace_id: trace.traceId, message: e?.message })));
    return json({ ...publicConfig(cfg, keyUsable(cfg, key)), build: { version: BUILD.version, commit: BUILD.commit.slice(0, 7) } });
  }
  if (read && pathname === "/api/guides") {
    state.route = "guides_list";
    const guides = await repo.listGuides({ limit: cfg.libraryPageSize });
    return json({ guides: guides.map((g) => ({ ...g, needs_recheck: Boolean(g.needs_recheck), logo: logoFor(cfg, g.slug), aliases: ALIASES[g.slug] || null })) }, 200, { "cache-control": "public, max-age=60" });
  }
  let m = /^\/api\/guides\/([a-z0-9-]{1,60})$/.exec(pathname);
  if (read && m) {
    state.route = "guide_get";
    const version = versionParam(url);
    const row = await repo.getGuide(m[1], version);
    if (!row) return noGuide(repo, m[1], version);
    return json({
      slug: row.slug, version: row.version, versions: row.versions, logo: logoFor(cfg, row.slug), guide: row.guide,
      // Open re-check items (N1/N2): the page shows a "needs re-check" notice while any is open.
      recheck: row.rechecks.length ? { reasons: row.rechecks.map((r) => r.reason), since: row.rechecks[0].opened_at } : null,
    }, 200, { "cache-control": "public, max-age=60" });
  }
  m = /^\/api\/guides\/([a-z0-9-]{1,60})\/feedback$/.exec(pathname);
  if (method === "POST" && m) {
    state.route = "feedback";
    if (!isSameOrigin(request, url, cfg.corsOrigins)) return problem(403, "bad_origin", "Cross-site requests are not allowed.");
    const body = await readJson(request, 1024);
    if (!body.ok) return body.response;
    const kind = body.value?.kind;
    if (!["helpful", "outdated", "wrong", "missing"].includes(kind)) return problem(400, "bad_kind", "Unknown feedback type.");
    const claim = typeof body.value.claim === "string" && /^[a-z0-9_-]{1,48}$/.test(body.value.claim) ? body.value.claim : null;
    // Feedback belongs to the version that was read; only reports on the current one can flag the guide.
    const version = Number.isInteger(body.value.version) && body.value.version > 0 && body.value.version < 10000 ? body.value.version : null;
    const row = await repo.getGuide(m[1], version);
    if (!row) return noGuide(repo, m[1], version);
    await repo.addFeedback(row.guide_version_id, kind, claim, state.visitor);
    // N2: "wrong"/"outdated" from enough distinct visitors queues the guide for re-research.
    let queued = false;
    if (row.status === "published" && (kind === "wrong" || kind === "outdated")) {
      try {
        if ((await repo.negativeFeedbackVisitors(row.guide_version_id)) >= cfg.feedbackRecheckThreshold) {
          await repo.openRecheck({ appId: row.app_id, guideVersionId: row.guide_version_id, reason: "feedback", detail: { kind, claim } });
          queued = true;
          log("info", "recheck_queued", { trace_id: trace.traceId, slug: m[1], reason: "feedback", kind });
        }
      } catch (e) { log("warn", "recheck_queue_failed", { trace_id: trace.traceId, message: e?.message }); }
    }
    return json({ ok: true, queued }, 201);
  }
  m = /^\/api\/runs\/(run_[a-z0-9]{1,40})$/.exec(pathname);
  if (read && m) {
    state.route = "run_get";
    const run = await repo.getRun(m[1]);
    return run ? json(run) : problem(404, "not_found", "Run not found.");
  }
  if (method === "POST" && pathname === "/api/client-error") {
    state.route = "client_error";
    return clientError(request, url, cfg, trace, state);
  }
  if (method === "POST" && pathname === "/api/generate") {
    state.route = "generate";
    return generate(request, url, env, ctx, cfg, repo, trace, state);
  }
  const allowed = allowedMethods(pathname);
  if (allowed) {
    state.route = "method_not_allowed"; state.errorCode = "method_not_allowed";
    return problem(405, "method_not_allowed", `Use ${allowed} for this endpoint.`, {}, { allow: allowed });
  }
  state.route = "not_found";
  return problem(404, "not_found", "Not found.");
}

/** Methods each API path accepts (for 405 + Allow), or null for unknown paths. */
function allowedMethods(pathname) {
  if (["/api/health", "/api/config", "/api/guides"].includes(pathname)) return "GET, HEAD";
  if (pathname === "/api/generate" || pathname === "/api/client-error") return "POST";
  if (/^\/api\/guides\/[a-z0-9-]{1,60}\/feedback$/.test(pathname)) return "POST";
  if (/^\/api\/guides\/[a-z0-9-]{1,60}$/.test(pathname) || /^\/api\/runs\/run_[a-z0-9]{1,40}$/.test(pathname)) return "GET, HEAD";
  return null;
}

const CLIENT_ERROR_KINDS = ["error", "unhandledrejection", "api", "render", "stream"];
/**
 * Browser error reports (uncaught errors, failed API calls, dropped streams). Kept small and
 * structured: no free-form payloads, PII redacted, stored only in the Worker's structured logs
 * (joined to the browser's own request via trace_id). Rate-limited like every API call.
 */
async function clientError(request, url, cfg, trace, state) {
  if (!cfg.clientErrorReporting) return new Response(null, { status: 204 });
  if (!isSameOrigin(request, url, cfg.corsOrigins)) return problem(403, "bad_origin", "Cross-site requests are not allowed.");
  const body = await readJson(request, 2048);
  if (!body.ok) return body.response;
  const v = body.value || {};
  if (!CLIENT_ERROR_KINDS.includes(v.kind)) return problem(400, "bad_kind", "Unknown error kind.");
  const text = (s, max) => (typeof s === "string" ? redactPII(s.replace(/[\u0000-\u001f]/g, " ")).slice(0, max) : null);
  const path = typeof v.path === "string" && /^\/[\w\-./?=&%]{0,160}$/.test(v.path) ? v.path.split("?")[0] : null;
  log("warn", "client_error", {
    trace_id: trace.traceId,
    kind: v.kind,
    message: text(v.message, 300),
    code: typeof v.code === "string" && /^[a-z_]{1,40}$/.test(v.code) ? v.code : null,
    status: Number.isInteger(v.status) && v.status >= 0 && v.status < 600 ? v.status : null,
    path,
    client_trace: typeof v.trace === "string" && /^[0-9a-f]{32}$/.test(v.trace) ? v.trace : null,
    build: typeof v.build === "string" ? v.build.slice(0, 20) : null,
    visitor_hash: state.visitor,
  });
  state.errorCode = `client_${v.kind}`;
  return new Response(null, { status: 204 });
}

async function generate(request, url, env, ctx, cfg, repo, trace, state) {
  if (!isSameOrigin(request, url, cfg.corsOrigins)) return problem(403, "bad_origin", "Cross-site requests are not allowed.");
  if (!cfg.generationEnabled) return problem(503, "disabled", "Live generation is switched off right now. Browse the library instead.");
  if (!cfg.hasAnthropicKey) return problem(503, "not_configured", "Live generation isn't configured on this deployment yet.");

  const body = await readJson(request, 4096);
  if (!body.ok) return body.response;
  const parsed = parseAppQuery(body.value?.query, cfg.maxQueryLength);
  if (!parsed.ok) { state.errorCode = "bad_query"; return problem(400, "bad_query", parsed.reason); }

  // Re-use a recent guide unless the visitor explicitly asks for a fresh run.
  if (body.value?.force !== true) {
    for (const slug of [parsed.slug, aliasFor(parsed.slug)].filter(Boolean)) {
      const age = await repo.guideAgeDays(slug);
      if (age != null && age <= cfg.guideCacheDays) return json({ cached: true, slug });
    }
  }

  // A key that is known not to work, or that nobody has been able to check, never gets a run started.
  if (!keyUsable(cfg, await readKeyStatus(repo))) return problem(503, "not_configured", "Live generation isn't configured on this deployment yet.");

  if (!(await verifyTurnstile(env, cfg, body.value?.turnstileToken, request.headers.get("cf-connecting-ip")))) {
    state.errorCode = "turnstile"; return problem(403, "turnstile_failed", "Please complete the human check and try again.");
  }
  const reservation = await reserveRun(repo, cfg, state.visitor);
  if (!reservation.ok) { state.errorCode = reservation.code; return problem(429, reservation.code, reservation.message); }

  let runId;
  try {
    runId = await repo.createRun({
      traceId: trace.traceId, query: parsed.query, kind: parsed.kind, slug: parsed.slug, visitorHash: state.visitor,
      config: { models: cfg.models, effort: cfg.effort, checkerMaxRevisions: cfg.checkerMaxRevisions },
    });
  } catch (e) {
    await releaseRun(repo, state.visitor);
    log("error", "run_create_failed", { trace_id: trace.traceId, message: e?.message });
    state.errorCode = "storage_unavailable";
    return problem(503, "storage_unavailable", "We couldn’t start a run right now. Your daily allowance wasn’t used. Please try again shortly.", { retryable: true }, { "retry-after": "30" });
  }
  log("info", "run_started", { trace_id: trace.traceId, run_id: runId, kind: parsed.kind, slug: parsed.slug });

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  let open = true;
  const send = async (event, data) => {
    if (!open) return;
    try { await writer.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)); } catch { open = false; }
  };
  let seq = 0;
  const emit = async (evt) => {
    const span = childSpan(trace);
    seq += 1;
    const record = { seq, ...evt, at: new Date().toISOString() };
    await send("step", record);
    try { await repo.addStep(runId, seq, evt, span.spanId); } catch (e) { log("warn", "step_persist_failed", { run_id: runId, message: e?.message }); }
    log(evt.status === "failed" ? "warn" : "info", "agent_step", { trace_id: trace.traceId, span_id: span.spanId, parent_span_id: trace.spanId, run_id: runId, agent: evt.agent, phase: evt.phase, status: evt.status, duration_ms: evt.duration_ms ?? null });
  };
  const heartbeat = setInterval(() => { if (open) writer.write(enc.encode(`: keep-alive\n\n`)).catch(() => { open = false; }); }, 15000);

  const work = (async () => {
    await send("run", { run_id: runId, trace_id: trace.traceId, slug: parsed.slug });
    let usage = null;
    try {
      await emit({ agent: "orchestrator", phase: "plan", status: "done", message: `Planned run for "${parsed.query}": research → probe → write → evidence gate → check → publish` });
      const out = await runPipeline({ query: parsed.query, kind: parsed.kind, slug: parsed.kind === "url" ? null : parsed.slug }, { env, cfg, emit });
      usage = out.usage;
      const pub = await repo.publishGuide(out.guide, { origin: "generated", runId });
      await emit({ agent: "orchestrator", phase: "publish", status: "done", message: `Published ${out.guide.app.name} as version ${pub.version}` });
      await repo.finishRun(runId, { status: "succeeded", usage, resultSlug: pub.slug });
      await send("done", { slug: pub.slug, version: pub.version, run_id: runId });
      log("info", "run_succeeded", { trace_id: trace.traceId, run_id: runId, slug: pub.slug, tokens_in: usage.input_tokens, tokens_out: usage.output_tokens });
    } catch (e) {
      const err = e instanceof AgentError ? e : classifyLlmError(e);
      if (err.code === "llm_auth") await repo.recordServiceStatus("model_key", { status: "failed", reason: err.code, at: new Date().toISOString() }).catch((x) => log("warn", "key_status_not_saved", { message: x?.message }));
      const refunded = err.ourFault ? await releaseRun(repo, state.visitor) : false;
      log("error", "run_failed", { trace_id: trace.traceId, run_id: runId, code: err.code, message: err.message, cause: err.cause?.message?.slice(0, 300), status: err.cause?.status ?? null, refunded });
      await repo.finishRun(runId, { status: "failed", errorCode: err.code, errorMessage: err.message, usage }).catch(() => {});
      await send("error", { code: err.code, message: err.message, retryable: err.retryable, refunded, run_id: runId, trace_id: trace.traceId });
    } finally {
      clearInterval(heartbeat);
      open = false;
      try { await writer.close(); } catch { /* already closed */ }
    }
  })();
  ctx.waitUntil(work);

  return new Response(readable, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-run-id": runId, "x-accel-buffering": "no" },
  });
}

/** ?version=2 as a number, or null for the current version. */
function versionParam(url) {
  const v = url.searchParams.get("version");
  return v && /^\d{1,4}$/.test(v) ? Number(v) : null;
}
/** 404 that tells a missing version of a guide apart from a provider without one. */
async function noGuide(repo, slug, version) {
  return version != null && (await repo.guideHead(slug))
    ? problem(404, "version_not_found", "That version of the guide doesn’t exist.")
    : problem(404, "not_found", "No guide for that app yet.");
}

/** Same-site redirect. Callers pass paths built from fixed routes and slugs, never a visitor's text. */
const redirect = (status, location) => new Response(null, { status, headers: { location, "cache-control": "no-cache" } });
/** The proper address for a page typed with capitals, spaces or a slash at the end; null if it's already right. */
function tidyPath(pathname) {
  const bare = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  const m = /^\/g\/([^/]{1,180}?)(\.md)?$/i.exec(bare);
  let to = null;
  if (m) {
    let name;
    try { name = decodeURIComponent(m[1]); } catch { return null; }
    // Only ordinary names are tidied; anything with other characters stays "not found".
    const slug = /^[\p{L}\p{N} ._-]+$/u.test(name) ? slugify(name) : "";
    if (slug) to = `/g/${slug}${m[2] ? ".md" : ""}`;
  } else if (SPA_ROUTES.some((re) => re.test(bare))) to = bare;
  return to && to !== pathname ? to : null;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The page shell with this guide's own title and description, so a shared link says what it is. */
function guidePage({ name, summary, version }, slug, request) {
  const shell = ASSETS["/index.html"];
  const etag = `${shell.etag.slice(0, -1)}-${slug}-${version}"`;
  const headers = { "content-type": shell.type, etag, "cache-control": "no-cache" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  if (request.method === "HEAD") return new Response(null, { headers });
  const title = escapeHtml(`${name} OAuth app setup — OAuth Atlas`);
  const about = escapeHtml(String(summary || "").slice(0, 300));
  const body = shell.body
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*/, (_, tag) => tag + title)
    .replace(/(<meta (?:name="description"|property="og:description") content=")[^"]*/g, (all, tag) => (about ? tag + about : all));
  return new Response(body, { headers });
}

/** Hashed same-origin logo URL for a guide, or null (the UI then shows a monogram). */
function logoFor(cfg, slug) {
  return cfg.providerLogos ? LOGOS[slug] || null : null;
}

// Cache policy: the shell and service worker revalidate every time; assets requested with their
// content hash (?v=…) never change, so they are cached for a year; anything else for an hour.
function asset(path, request) {
  const a = ASSETS[path];
  const versioned = new URL(request.url).searchParams.has("v");
  const cacheControl = path === "/index.html" || path === "/sw.js" ? "no-cache" : versioned ? "public, max-age=31536000, immutable" : "public, max-age=3600";
  if (request.headers.get("if-none-match") === a.etag) return new Response(null, { status: 304, headers: { etag: a.etag, "cache-control": cacheControl } });
  return new Response(request.method === "HEAD" ? null : a.body, { headers: { "content-type": a.type, etag: a.etag, "cache-control": cacheControl } });
}
