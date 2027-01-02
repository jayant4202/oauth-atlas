# Observability

Every request is traced, logged and stored. No raw IPs, emails or query text containing PII are kept.

## Tracing (W3C Trace Context)

* Each request continues an incoming `traceparent` header or starts a new trace (`src/lib/trace.js`).
* Responses carry `traceparent` and `x-trace-id`. Quote the trace id in bug reports.
* A generation run has the request span as parent. **Each agent step gets a child span**, recorded in `run_steps.span_id` and the `agent_step` log line with `parent_span_id`.
* `generation_runs.trace_id` links a run to its request rows and log lines.

## Structured logs (Workers Logs, `observability.enabled: true`)

One JSON line per event. Every field passes through `redactDeep` (emails, phones and IPs are masked) before it is written.

| Event | Level | Key fields |
|---|---|---|
| `request` | info / error (5xx) | trace_id, span_id, method, route, path, status, duration_ms, client_class, country, colo, error_code |
| `run_started` | info | trace_id, run_id, kind, slug |
| `agent_step` | info / warn | trace_id, span_id, parent_span_id, run_id, agent, phase, status, duration_ms |
| `run_succeeded` | info | run_id, slug, tokens_in, tokens_out (the guide also stores `meta.tokens_used`) |
| `run_failed` | error | run_id, code (`budget_exceeded` when `RUN_TOKEN_BUDGET` is reached; refunded), message |
| `step_persist_failed`, `request_log_failed` | warn | message |
| `unhandled` | error | code (`storage_unavailable` → 503 with Retry-After, else `internal` → 500), message; the response carries the trace id |
| `client_error` | warn | kind (`error`, `unhandledrejection`, `api`, `render`, `stream`), message (redacted, ≤300 chars), code, status, path, client_trace (the failed request's trace id), build |
| `purge_done` / `purge_failed` | info / error | |
| `key_check` | info / warn / error | status (`ok`, `inconclusive`, `failed`), code (v2.0.0) |
| `key_check_failed`, `key_status_unreadable`, `key_status_not_saved` | warn / error | message (storage problem; generation counts as unavailable) |
| `freshness_done` | info | checked, changed, recovered, errors, slugs (v1.4.0) |
| `freshness_changed` | warn | slug, changed, checks (`<check>:<before>-><after>`) |
| `freshness_guide_failed` / `freshness_failed` / `freshness_skipped` | error / error / info | slug, message / message / reason |
| `recheck_queued` / `recheck_queue_failed` | info / warn | trace_id, slug, reason, kind / message |

Live tail: `npx wrangler tail oauth-atlas --format pretty`.

**Cloudflare Workers observability** (`wrangler.jsonc → observability`): every request is sampled (`head_sampling_rate: 1`) for logs and traces, both persisted and searchable in the dashboard (Workers & Pages → oauth-atlas → Observability). Invocation logs are on, Workers **Issues** groups recurring errors, and query strings are kept (`redact_query_string: false`) because they hold only search terms and filters; application logs redact PII before writing. Trace ids from `x-trace-id` match the `trace_id` field in every log line.

**Build identity.** `/api/health` and `/api/config` report `version` and `commit` (from Workers Builds' `WORKERS_CI_COMMIT_SHA`). The footer shows the version only, browser error reports carry them, and the smoke test uses them to confirm what production runs.

**Browser errors.** The UI reports uncaught errors, unhandled rejections, 5xx API failures, render failures and dropped live streams to `/api/client-error` (at most 8 distinct reports per page load, deduplicated). Network and offline errors aren't reported (they'd fail anyway). Switch off with `CLIENT_ERROR_REPORTING=false`.

**Visits** are counted by Cloudflare Web Analytics (cookieless; Cloudflare injects the beacon on the custom domain; the CSP allows it when `WEB_ANALYTICS` is on). **Post-deploy health in real browsers** comes from the live suite in `smoke.yml` (six browser/device profiles plus a slow network, after every deploy and daily); its Playwright report is kept as a workflow artifact for 14 days.

## Stored request log (D1 `request_log`)

Written for every request (`REQUEST_LOG_ENABLED`) through `waitUntil`, so it never delays the response. Kept for `REQUEST_LOG_RETENTION_DAYS` (30 by default). The visitor is identified only by the daily-rotating HMAC pseudonym.

Useful queries (`npx wrangler d1 execute oauth-atlas --remote --command "<sql>"`):

```sql
-- traffic and errors by route, last 24h
SELECT route, status, COUNT(*) n, ROUND(AVG(duration_ms)) avg_ms
FROM request_log WHERE created_at > datetime('now','-1 day') GROUP BY route, status ORDER BY n DESC;

-- generation outcomes and token spend, last 7 days
SELECT status, error_code, COUNT(*) runs, SUM(tokens_input) tin, SUM(tokens_output) tout
FROM generation_runs WHERE started_at > datetime('now','-7 day') GROUP BY status, error_code;

-- slowest agent steps
SELECT agent, phase, MAX(duration_ms) max_ms, ROUND(AVG(duration_ms)) avg_ms
FROM run_steps WHERE status='done' GROUP BY agent, phase ORDER BY avg_ms DESC;

-- everything about one trace
SELECT * FROM request_log WHERE trace_id = ?;  SELECT * FROM generation_runs WHERE trace_id = ?;

-- which guides people flag as outdated/wrong
SELECT a.slug, f.kind, COUNT(*) FROM feedback f JOIN guide_versions g ON g.id=f.guide_version_id
JOIN apps a ON a.id=g.app_id GROUP BY a.slug, f.kind ORDER BY 3 DESC;
```

## User-visible run log

`/runs/<run_id>` replays every persisted step: agent, phase, status, message, duration and detail. Detail includes search, fetch and probe counts, gate changes and checker verdicts. Failed runs show the error code. This is what makes "what the agents did" inspectable by end users and not only by operators.

## Signals to watch

| Signal | Where | Action |
|---|---|---|
| `generation_runs` failed share > 20% | SQL above | Check `error_code`: `bad_output` / `truncated` usually means the token cap is too low; `no_findings` usually means bad input |
| `daily_limit` 429s | `request_log.error_code` | Raise `RUNS_PER_DAY_GLOBAL`, or leave it if the cap is doing its job |
| `limiter_unavailable` | logs | D1 problem. Generation fails closed until it recovers |
| Open re-check items | `recheck_queue` ([OPERATIONS → Re-check queue](OPERATIONS.md#re-check-queue)) | Re-research or dismiss within a week |
| `key_check` with status `failed` | logs | The model key doesn't work and generation is off: replace or delete the key |
| `freshness_changed` | logs | A provider changed behaviour: review the guide, re-research if the change matters |
| `budget_exceeded` share of runs | `generation_runs.error_code` | Raise `RUN_TOKEN_BUDGET` if real runs hit it; if one query does, it may be abusive |
| Feedback `outdated` / `wrong` | `feedback` | Already queued for re-check; read comments for detail |
