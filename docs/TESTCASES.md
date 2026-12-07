# Test cases

Automated tests (vitest) map 1:1 to the IDs below. Run them with `npm test`. Manual checks are listed at the end.

| ID | Area | What it proves | Suite |
|---|---|---|---|
| TC-SCH-01 | Schema | Every curated seed passes the production validator | schema |
| TC-SCH-02 | Schema | Seeds cover all 4 difficulty levels and ≥4 gate types | schema |
| TC-SCH-03 | Evidence | All three labels occur, and every `tested` claim cites a probe source | schema |
| TC-SCH-04 | Evidence | A claim citing an unknown source is rejected | schema |
| TC-SCH-05 | Evidence | A `sourced` or `tested` claim with no source is rejected | schema |
| TC-SCH-06 | Schema | Non-https URLs, `javascript:` URLs, inverted ranges and dangling claim refs are rejected | schema |
| TC-SCH-07 | API contract | Structured-output schemas use only supported features (additionalProperties:false, every property required, no min/max) | schema |
| TC-SCH-08 | Schema | Evidence summary counts add up | schema |
| TC-MD-01 | Export | Markdown export has the decision table, checklist, evidence and status key for every seed | schema |
| TC-MD-02 | Export / security | Pipes and newlines from agent text are escaped in Markdown tables | schema |
| TC-IN-01 | Input | Names and URLs are accepted and slugified | security |
| TC-IN-02 | Input / security | Empty, oversized, markup, localhost, IP-literal and non-string input is rejected | security |
| TC-IN-03 | SSRF | The outbound guard blocks http, private IPs, internal TLDs, credentials, odd ports and non-https schemes | security |
| TC-PR-01 | SSRF | Unsafe URLs are never fetched | security |
| TC-PR-02 | SSRF | A redirect to a private host is blocked at the hop | security |
| TC-PR-03 | DoS | The response body read is capped | security |
| TC-PR-04 | Evidence | Authorize classification: 404/5xx fail, 429 inconclusive, an echoed client_id is not "rejection" | security |
| TC-PR-05 | Prober | Discovery metadata is parsed and the target budget respected | security |
| TC-CFG-01 | Config / secrets | Values are clamped; secrets never appear in config or the public config | security |
| TC-PII-01 | Privacy | Emails, phones and IPs are redacted | security |
| TC-RL-01 | Abuse / cost | Global and per-visitor run caps hold; a broken limiter fails closed | security |
| TC-UI-01 | UI | `app.js` parses (catches syntax errors before a browser does) | ui |
| TC-UI-02 | UI / deploy | Assets are content-hashed for cache busting | ui |
| TC-UI-03 | XSS | The UI never writes HTML strings (`innerHTML`, `insertAdjacentHTML`, `document.write`) | ui |
| TC-UI-04 | Offline / caching | The service worker and manifest are served with the right types; hashed assets are immutable; the shell is no-cache; CSP allows the worker | errors |
| TC-ERR-01 | Errors | Provider 401/403/429/5xx/400, timeouts and network failures map to typed errors with visitor-safe messages (no provider body, no key material) | errors |
| TC-ERR-02 | Errors | SDK exceptions inside `runAgent` surface as `AgentError` | errors |
| TC-RL-02 | Cost / fairness | `releaseRun` refunds a failed run to the visitor and global budgets; failures are swallowed | errors |
| TC-API-12 | HTTP | Wrong methods on known endpoints return 405 with `Allow`; unknown paths still 404 | errors |
| TC-UI-05 | UI / correctness | Every view renders through a render-scoped `show()` (no stale overwrite) | release |
| TC-UI-06 | UI / resilience | Every browser `fetch` has a timeout or is a keepalive beacon | release |
| TC-UI-07 | UI / security | `safeHref` allows `#anchors`, same-site paths and https only (regression OA-15) | release |
| TC-REL-01 | Release | `/api/health` and `/api/config` report the build version and commit | release |
| TC-ERR-03 | Errors / privacy | Client error reports are accepted, PII-redacted and logged | release |
| TC-ERR-04 | Errors / security | Client error endpoint refuses bad kinds, non-JSON, oversized and cross-site posts; 405 on GET | release |
| TC-ERR-05 | Errors | Malformed report fields are dropped, control characters stripped | release |
| TC-ERR-06 | Config | Client error reporting can be switched off | release |
| TC-ERR-07 | Errors | A D1 failure returns 503 `storage_unavailable` with Retry-After and a reference, internals hidden | release |
| TC-ERR-08 | Errors | The app shell loads while D1 is down | release |
| TC-ERR-09 | Errors | Other unexpected errors stay 500 `internal` | release |
| TC-SEC-01 | Security | Production CSP has `upgrade-insecure-requests`; local/test doesn't | release |
| TC-SEC-02 | Security | Public config never contains secret values | release |
| TC-SEC-03 | Security / offline | Offline fallback page has no script, inline style or handlers | release |
| TC-SEC-04 | Security | `index.html`: noscript fallback, hashed modulepreload, no inline script or handlers | release |
| TC-SEC-05 | Security | `_blank` links use `rel=noopener`; only https external hrefs | release |
| TC-ORC-01 | Orchestrator | The dossier JSON block is extracted | pipeline |
| TC-ORC-02 | Grounding | Only URLs the tools retrieved count as grounded; unsafe URLs are dropped | pipeline |
| TC-ORC-03 | Evidence gate | Hallucinated sources and off-domain links are removed; over-claimed labels are lowered | pipeline |
| TC-ORC-04 | Maker–checker | The Checker can lower but never raise a claim | pipeline |
| TC-ORC-05 | End to end | Research → probe → write → gate → check(revise) → write → gate → check(pass) → valid guide; tools, structured output and adaptive thinking are wired as documented | pipeline |
| TC-ORC-06 | Errors | No findings means a clear `no_findings` error and nothing is published | pipeline |
| TC-ORC-07 | Errors | Model refusal and truncation surface as typed errors | pipeline |
| TC-ORC-08 | Evidence gate | A correct guide passes the gate unchanged (no false downgrades) | pipeline |
| TC-API-01 | HTTP / security | SPA routes have a strict CSP, HSTS, nosniff and a trace id | worker |
| TC-API-02 | Tracing | An incoming W3C `traceparent` is continued | worker |
| TC-API-03 | API | The library lists all 9 seeds with card fields | worker |
| TC-API-04 | API | Guide fetch works; unknown and malformed slugs return 404 | worker |
| TC-API-05 | API | Markdown export route | worker |
| TC-API-06 | Config | No key means generation is reported disabled and returns 503 | worker |
| TC-API-07 | CSRF / input | Cross-site (403), wrong content type (415), bad JSON (400), markup (400) and oversized body (413) are rejected | worker |
| TC-API-08 | Cost | A cached guide is returned without spending a run | worker |
| TC-API-09 | Logging / privacy | Every request is logged; the raw IP is never stored; feedback is stored | worker |
| TC-API-10 | Abuse | Per-visitor API rate limit returns 429 | worker |
| TC-API-11 | HTTP | Unknown paths return 404 with security headers | worker |
| TC-DB-01 | DB | Publishing v2 supersedes v1 and keeps the history | worker |
| TC-DB-02 | DB / privacy | Runs and steps persist; stored query and error text is redacted | worker |
| TC-DB-03 | DB | CHECK and FK constraints reject invalid rows | worker |
| TC-DB-04 | DB / retention | Purge removes expired counters and old logs | worker |

## End-to-end (Playwright, `tests/e2e/`, 5 browser projects)

| ID | What it proves |
|---|---|
| E2E-PG-01 | Each page renders with no console errors, CSP violations or horizontal overflow (Chromium, Firefox, WebKit, Pixel 7, iPhone 14) |
| E2E-PG-02/03 | Unknown guide shows a helpful view; footer shows the build version |
| E2E-A11Y-01 | No serious/critical axe (WCAG 2.1 AA) violations on any page |
| E2E-FT-01..04 | Cards show key facts and open guides; search, filter counts, sort and URL state; empty state; `/` shortcut and exact-match submit |
| E2E-FT-05..08 | Step progress persists; on-this-page and evidence links jump; feedback once; Markdown export |
| E2E-FT-09..11 | Generation (mocked): live progress → published guide; provider failure with refund note and retry; disabled state |
| E2E-RS-01..06 | 503 retry, persistent 500 with reference + Try again + client error report, network failure, hung request timeout, 429, Cloudflare HTML 502 |
| E2E-RS-07 | A slow superseded page never overwrites the current one |
| E2E-RS-08..10 | Generation: no response, dropped stream → polling → success, daily limit without retry loop |
| E2E-RS-11..13 | Offline: saved copy labelled, unopened page explains, banner appears and clears |
| E2E-SEC-01..05 | Headers + trace ids everywhere; cross-site/content-type/size/method refusals; injection attempts inert; agent markup inert and unsafe links never created (all engines); external links safe |

## Manual checks (per release)

| ID | Check | How |
|---|---|---|
| TC-M-01 | Library, guide, generate-disabled and about pages render with no console errors | Browser preview (desktop and 375 px mobile) |
| TC-M-02 | No horizontal scroll on mobile | `document.documentElement.scrollWidth === innerWidth` |
| TC-M-03 | Live probes re-run | `npm run probe:seed` |
| TC-M-04 | Source spot-check of ≥10% of claims, timelines first | Record in `docs/VERIFICATION.md` |
| TC-M-05 | One live generation end to end (needs the API key) | `/new` → a provider not in the library → check the run log and the published guide |
| TC-M-06 | Production headers | `curl -sI https://oauth-atlas.apps.jayantgoswami.com/` |
| TC-M-07 | Offline | Open a guide, stop the server or go offline, reload: the saved copy shows with a notice; an unopened guide shows "Connection problem" with *Try again* |
| TC-M-08 | Provider failure UX | Run generation with an invalid key: `llm_auth` message, "didn't count toward your daily limit", run-log link |
| TC-M-09 | Cross-browser | Automated since v1.2.0 (E2E, five projects). By hand: Safari on a real iPhone and Samsung Internet |
