// OAuth Atlas — Cloudflare Worker entry point (router, tracing, request logging, SSE for live runs).

import { loadConfig, publicConfig } from "./config.js";
import { makeRepo } from "./db/repo.js";
import { json, problem, readJson, securityHeaders, withHeaders, isSameOrigin } from "./lib/http.js";
import { startTrace, childSpan, requestFields, log } from "./lib/trace.js";
import { parseAppQuery } from "./lib/input.js";
import { visitorHash, checkApiRate, reserveRun, verifyTurnstile } from "./lib/guard.js";
import { toMarkdown } from "./lib/markdown.js";
import { runPipeline } from "./agents/orchestrator.js";
import { AgentError } from "./agents/llm.js";
import { ASSETS } from "./generated/assets.js";

const SPA_ROUTES = [/^\/$/, /^\/g\/[a-z0-9-]{1,60}$/, /^\/new$/, /^\/about$/, /^\/runs\/run_[a-z0-9]{1,40}$/];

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
      state.errorCode = "internal";
      log("error", "unhandled", { trace_id: trace.traceId, message: e?.message, stack: e?.stack?.slice(0, 500) });
      response = problem(500, "internal", "Something went wrong. Reference: " + trace.traceId);
    }
    response = withHeaders(response, { ...securityHeaders({ turnstile: cfg.requireTurnstile }), traceparent: trace.traceparent, "x-trace-id": trace.traceId });

    const fields = { ...requestFields(request, url, trace), route: state.route, status: response.status, duration_ms: Date.now() - started, visitor_hash: state.visitor, error_code: state.errorCode };
    log(response.status >= 500 ? "error" : "info", "request", fields);
    if (cfg.requestLogEnabled && env.DB) {
      ctx.waitUntil(repo.logRequest(fields).catch((e) => log("warn", "request_log_failed", { message: e?.message })));
    }
    return response;
  },

  async scheduled(_event, env, ctx) {
    const cfg = loadConfig(env);
    ctx.waitUntil(makeRepo(env.DB).purge(cfg.requestLogRetentionDays).then(
      () => log("info", "purge_done", {}),
      (e) => log("error", "purge_failed", { message: e?.message }),
    ));
  },
};

async function route(request, url, env, ctx, cfg, repo, trace, state) {
  const { pathname } = url;
  const method = request.method;

  // Static shell and assets
  if (method === "GET" || method === "HEAD") {
    if (SPA_ROUTES.some((re) => re.test(pathname))) { state.route = "page"; return asset("/index.html", request); }
    if (ASSETS[pathname]) { state.route = "asset"; return asset(pathname, request); }
    const md = /^\/g\/([a-z0-9-]{1,60})\.md$/.exec(pathname);
    if (md) {
      state.route = "guide_md";
      const row = await repo.getGuide(md[1]);
      if (!row) return problem(404, "not_found", "No guide for that app yet.");
      return new Response(toMarkdown(row.guide, { url: `${url.origin}/g/${md[1]}` }), {
        headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=300", "content-disposition": `inline; filename="${md[1]}-oauth-guide.md"` },
      });
    }
  }
  if (!pathname.startsWith("/api/")) { state.route = "not_found"; return problem(404, "not_found", "Not found."); }

  state.visitor = await visitorHash(request, env);
  if (!(await checkApiRate(repo, cfg, state.visitor))) {
    state.route = "rate_limited"; state.errorCode = "rate_limited";
    return problem(429, "rate_limited", "Too many requests. Slow down a little.", {}, { "retry-after": "60" });
  }

  if (method === "GET" && pathname === "/api/health") { state.route = "health"; return json({ ok: true, trace_id: trace.traceId }); }
  if (method === "GET" && pathname === "/api/config") { state.route = "config"; return json(publicConfig(cfg)); }
  if (method === "GET" && pathname === "/api/guides") {
    state.route = "guides_list";
    return json({ guides: await repo.listGuides({ limit: cfg.libraryPageSize }) }, 200, { "cache-control": "public, max-age=60" });
  }
  let m = /^\/api\/guides\/([a-z0-9-]{1,60})$/.exec(pathname);
  if (method === "GET" && m) {
    state.route = "guide_get";
    const v = url.searchParams.get("version");
    const version = v && /^\d{1,4}$/.test(v) ? Number(v) : null;
    const row = await repo.getGuide(m[1], version);
    if (!row) return problem(404, "not_found", "No guide for that app yet.");
    return json({ slug: row.slug, version: row.version, versions: row.versions, guide: row.guide }, 200, { "cache-control": "public, max-age=60" });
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
    const row = await repo.getGuide(m[1]);
    if (!row) return problem(404, "not_found", "No guide for that app yet.");
    await repo.addFeedback(row.guide_version_id, kind, claim, state.visitor);
    return json({ ok: true }, 201);
  }
  m = /^\/api\/runs\/(run_[a-z0-9]{1,40})$/.exec(pathname);
  if (method === "GET" && m) {
    state.route = "run_get";
    const run = await repo.getRun(m[1]);
    return run ? json(run) : problem(404, "not_found", "Run not found.");
  }
  if (method === "POST" && pathname === "/api/generate") {
    state.route = "generate";
    return generate(request, url, env, ctx, cfg, repo, trace, state);
  }
  state.route = "not_found";
  return problem(404, "not_found", "Not found.");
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
    const age = await repo.guideAgeDays(parsed.slug);
    if (age != null && age <= cfg.guideCacheDays) return json({ cached: true, slug: parsed.slug });
  }

  if (!(await verifyTurnstile(env, cfg, body.value?.turnstileToken, request.headers.get("cf-connecting-ip")))) {
    state.errorCode = "turnstile"; return problem(403, "turnstile_failed", "Please complete the human check and try again.");
  }
  const reservation = await reserveRun(repo, cfg, state.visitor);
  if (!reservation.ok) { state.errorCode = reservation.code; return problem(429, reservation.code, reservation.message); }

  const runId = await repo.createRun({
    traceId: trace.traceId, query: parsed.query, kind: parsed.kind, slug: parsed.slug, visitorHash: state.visitor,
    config: { models: cfg.models, effort: cfg.effort, checkerMaxRevisions: cfg.checkerMaxRevisions },
  });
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
      const code = e instanceof AgentError ? e.code : "internal";
      const msg = e instanceof AgentError ? e.message : "The agents hit an unexpected error.";
      log("error", "run_failed", { trace_id: trace.traceId, run_id: runId, code, message: e?.message });
      await repo.finishRun(runId, { status: "failed", errorCode: code, errorMessage: e?.message, usage }).catch(() => {});
      await send("error", { code, message: msg, run_id: runId, trace_id: trace.traceId });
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

function asset(path, request) {
  const a = ASSETS[path];
  if (request.headers.get("if-none-match") === a.etag) return new Response(null, { status: 304, headers: { etag: a.etag } });
  return new Response(request.method === "HEAD" ? null : a.body, {
    headers: { "content-type": a.type, etag: a.etag, "cache-control": path === "/index.html" ? "no-cache" : "public, max-age=3600" },
  });
}
