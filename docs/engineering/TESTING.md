# Testing: strategy, test cases and results

This is the single testing document for OAuth Atlas. Since v1.3.0 it replaces three separate files, and nothing from them was dropped:

| Part | What it answers | Was |
|---|---|---|
| [1. Strategy and release gates](#part-1-strategy-and-release-gates) | Which layers of testing exist, what each proves, the rules every release follows, how to run everything | `docs/engineering/TESTING.md` |
| [2. Test case catalogue](#part-2-test-case-catalogue) | Every test ID, what it proves and which suite runs it, plus the manual checks | `docs/TESTCASES.md` |
| [3. Test results by release](#part-3-test-results-by-release) | What ran for each release, the counts, scores and defects found (newest first) | `docs/TEST-RESULTS.md` |

**Keeping it current (every release):** add new IDs to Part 2 in the same change as the tests; add a results section at the top of Part 3 before tagging; change Part 1 only when a layer, gate or rule changes. Defects found by any layer go to [ISSUES.md](ISSUES.md) with the ID of the regression test that guards them. The [version history](VERSION-HISTORY.md) links each release to its results here.

## Part 1: Strategy and release gates

### Layers and what each proves

Every change goes through the same layers as the portfolio repo. They run locally with one command each, and on GitHub for every push and pull request (`.github/workflows/ci.yml`).

| Layer | Tool | What it proves | Command |
|---|---|---|---|
| Pre-commit | `.githooks/pre-commit` | No `.dev.vars`/`.env` staged, no secrets in staged changes (gitleaks), unit + regression suite passes. Runs from GitHub Desktop | automatic on commit |
| Unit + regression | Vitest | Worker routes, agents, evidence gate, maker–checker, prober SSRF guards, rate limits, PII redaction, error classification and refunds, storage failures, client error reporting, config clamping, schema and seed validity, logo safety, the key check, UI static checks (113 tests) | `npm test` |
| End-to-end | Playwright on `wrangler dev` + seeded local D1 | Every page in Chromium, Firefox, WebKit, iPad Mini, Android (Pixel 7) and iPhone 14: renders, no console errors or CSP violations, no horizontal overflow; every state at ten sizes in both themes, search, filters, sort, progress, evidence, feedback, generation UI (mocked) | `npm run test:e2e` |
| Resilience | Playwright request mocking | Retries on 503, persistent 500 with reference and retry, network failure, hung request timeout, 429, Cloudflare HTML 502, render race, generation with no response, dropped stream → polling, daily-limit 429, offline saved copy, offline unopened page, offline banner | part of `test:e2e` |
| Accessibility | axe-core in Playwright | No serious or critical WCAG 2.1 AA violations on any page (desktop engines) | part of `test:e2e` |
| Security (HTTP) | Playwright request API | Security headers and trace ids on every route, cross-site/content-type/size/method refusals, path and SQL injection attempts inert, no secrets in config | part of `test:e2e` |
| Security (rendering) | Playwright, all engines | Agent-written markup renders as text; `javascript:`/`data:` links never created; external links use `noopener` | part of `test:e2e` |
| Secrets | gitleaks (CI, full history) | No credentials anywhere in git history | CI only |
| Code security | Semgrep (CI) | No high-severity patterns in `src`, `public`, `scripts` (`p/javascript`, `p/secrets`, `p/security-audit`) | CI only |
| Dependencies | `npm audit` | No high or critical advisories in production dependencies | `npm run audit:prod` |
| Performance / a11y / SEO | Lighthouse CI | Accessibility ≥ 95 (error); performance, best practices, SEO ≥ 90 (warn) on `/`, a guide, `/new`, `/about` | `npm run lighthouse` |
| Bundle | `wrangler deploy --dry-run` | The Worker bundles | CI |
| Post-deploy browser suite | Playwright on the deployed Worker (`tests/live/`) | Every page in Chromium, Firefox, WebKit, iPad Mini, Pixel 7 and iPhone 14 plus a throttled slow-mobile network: renders without console/CSP errors or overflow, identical header and footer, logos load and columns line up, search, Markdown export, security headers and trace IDs on pages and API, API health and refusals, axe. Read-only and paced under the API rate limit. Runs after the smoke test on every deploy and daily | `LIVE_BASE_URL=… npm run test:live` |
| Production | `scripts/smoke.sh` | 33 live checks (34 with the custom-domain TLS check in CI): health and build commit, API, provider logo, Markdown, 404/405/403/415 handling, CSP and security headers, caching, service worker, manifest, TLS certificate expiry | `npm run smoke` |

### Release testing policy

These rules apply to every release, whatever its size.

1. **Security testing on every release, for every feature and fix.** CI runs gitleaks, Semgrep, `npm audit`, the security unit suite (`tests/security.test.js`, `tests/release.test.js → TC-SEC`) and the Playwright security specs on every push. A release is not tagged unless all are green. A change to an endpoint, input, header, link or rendering path must add or extend a `TC-SEC-*` / `E2E-SEC-*` test.
2. **Every bug fix ships with a test that fails without the fix.** Name it after the issue (for example `TC-UI-07 … (regression for OA-15)`), and record the issue in [ISSUES.md](ISSUES.md).
3. **Every new feature ships with unit tests and, if it is visible, an end-to-end test.** Add the IDs to the [test case catalogue](#part-2-test-case-catalogue).
4. **Full regression on every change.** The whole unit suite runs on every commit (pre-commit hook) and the whole unit + end-to-end + Lighthouse suite runs in CI. No test is skipped to make a release pass; intentional single-engine skips are listed below.
5. **Record the results.** Each release adds a section at the top of [Part 3](#part-3-test-results-by-release) with counts per layer, Lighthouse scores, the smoke result and defects found.
6. **Test the deployed site, not just the build.** After every deploy the smoke test and the live browser suite run against production (`smoke.yml`). A release isn't done until both are green; if they fail on something the release changed, follow [ROLLBACK.md](ROLLBACK.md).
7. **Every release has a rollback plan** in its [VERSION-HISTORY](VERSION-HISTORY.md) entry, checked before the release is committed.

### Setup on a Mac

```bash
brew install node gitleaks            # Node 20+; gitleaks for the pre-commit secret scan
npm ci
npx playwright install                # test browsers (~400 MB, cached)
git config core.hooksPath .githooks   # enable the pre-commit hook (once per clone)
```

GitHub Desktop runs the hook too. If Node isn't installed, the hook warns and lets the commit through; CI still runs everything.

### Everyday commands

```bash
npm test               # build + unit/regression (≈1 s)
npm run test:e2e       # starts wrangler dev on :8799 with a seeded local D1, runs all browsers
npx playwright test --project=chromium   # one engine, faster
npm run lighthouse     # performance/accessibility/SEO budgets → .lighthouseci/
npm run check          # production audit + unit + e2e
npm run smoke          # live checks against production (workers.dev)
```

A failed Playwright run leaves a screenshot and trace per failure in `test-results/`. Open one with `npx playwright show-trace test-results/<test>/trace.zip`, or the HTML report with `npx playwright show-report`.

### Known test-environment limits

- **Service workers are blocked in tests by default** (`serviceWorkers: "block"`), because Playwright's request mocks can't see requests a service worker handles. The offline tests allow them and run in Chromium only, where Playwright's offline emulation reaches the service worker reliably.
- **HTTP-level security checks run once** (Chromium project); they test the server, not the browser.
- **The test server uses `ENVIRONMENT=test`**, which omits `upgrade-insecure-requests` from the CSP. WebKit applies that directive even to `http://localhost`. Production keeps it (TC-SEC-01, smoke test).
- **Live generation isn't exercised end to end in CI** (it needs a paid API key). The pipeline is unit-tested with a mocked model (TC-ORC-05) and the UI with mocked API responses (E2E-FT-09/10, E2E-RS-08/09/10).

## Part 2: Test case catalogue

Every automated test name starts with its ID, so a failing test points straight to a row here. Unit and regression tests (Vitest, `npm test`) come first, then end-to-end (Playwright, `npm run test:e2e`), then the manual checks run each release.

### Unit and regression (Vitest, `tests/*.test.js`)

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
| TC-MD-03 | Export / security | Backslashes are escaped before other characters, so an escape can't be undone (CodeQL alert #1, OA-28) | schema |
| TC-MD-04 | Export / security | Agent text can't inject links, HTML, code-fence breakouts or non-https URLs | schema |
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
| TC-LOGO-01 | Brand / integrity | Every curated guide has a bundled logo; every logo passes the safety check; provenance recorded in `public/logos/SOURCES.md` | brand |
| TC-LOGO-02 | Brand / security | The build rejects logos with scripts, event handlers, external or `javascript:` references, CSS `url()`, foreign objects, no viewBox, > 12 KB or a bad file name | brand |
| TC-LOGO-03 | Brand / API | `/api/guides` and `/api/guides/:slug` return the hashed logo URL; logos are served same-origin as immutable SVG with the security headers | brand |
| TC-LOGO-04 | Config | `PROVIDER_LOGOS=false` removes logos (monograms everywhere) | brand |
| TC-LOGO-05 | UI / security | The UI only renders logos from this site's `/logos/` paths; a broken logo falls back to the monogram | brand |
| TC-UI-08 | UI | Rows: one stretched title link per provider, nothing cut off or hidden behind a dialog | brand |
| TC-UI-09 | UI / compliance | The footer links the licence, privacy and disclaimer pages; those keep every disclosure, and the licence page matches `LICENSE` word for word | brand |
| TC-LIC-01 | Compliance | LICENSE, README, `package.json` and the licence page all say proprietary, and nothing claims the project is open source | brand |
| TC-UI-10 | UI | Every gate type has a drawing, a name and an explanation; the old background is gone | brand |
| TC-KEY-01..10 | Reliability / cost | Key check: free call only; working, failed, unreachable and stale results; one check for many visitors; storage failure; never blocks a page; a run failing on the key switches generation off | v200 |
| TC-NF-01 | Routing | Unknown pages answer 404 with the site's page to browsers and JSON to other clients | v200 |
| TC-DS-01..03 | UI | No gradients, all-caps labels, coloured left borders or remote files; all three evidence labels explained; new cache names | v200 |
| TC-CFG-05 | UI | The footer's version is plain text: no link, tooltip or release-notes setting | brand |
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
| TC-FR-01 | Freshness (N1) | A live check moving pass → fail flags the guide; the guide API and library show it | v140 |
| TC-FR-02 | Freshness | Moves to or from inconclusive are not changes; a recovered guide's item closes | v140 |
| TC-FR-03 | Freshness | Only due guides are checked, a few per run, oldest first | v140 |
| TC-FR-04 | Freshness / SSRF | Probes per guide are capped; unsafe stored targets are never fetched | v140 |
| TC-FR-05 | Freshness / cron | The cron runs the purge then the job; `FRESHNESS_ENABLED=false` skips it | v140 |
| TC-FB-01 | Feedback queue (N2) | "wrong"/"outdated" queue the guide at the threshold; "helpful" doesn't | v140 |
| TC-FB-04 | Security | By default one visitor can't flag a guide, and one IPv6 network counts once | v140 |
| TC-FB-05 | Feedback | Feedback stays with the version that was read and never flags the current one from an old one | v140 |
| TC-ADR-01 | Addresses | Capitals, a final slash and other names redirect; a missing version is a 404 of its own; the page carries the guide's title | v140 |
| TC-FB-02 | Feedback queue | A higher threshold needs that many distinct visitors | v140 |
| TC-FB-03 | Feedback queue | Publishing a new version resolves open items and clears the notice | v140 |
| TC-BUD-01 | Cost (N3) | The run stops before the next model call once the budget is used; refunded | v140 |
| TC-BUD-02 | Cost | Never requests more output than the budget has left (floor 1024) | v140 |
| TC-BUD-03 | Cost / config | The budget is clamped and can't be switched off by a bad value | v140 |
| TC-FIX-01 | API | HEAD works on every read that advertises it (OA-31) | v140 |
| TC-FIX-02 | Data | Re-seeding keeps feedback and queue items and never unpublishes a newer version (OA-32) | v140 |
| TC-FIX-03 | Content | A withdrawn version is never served (OA-33) | v140 |
| TC-FIX-04 | Prober | The timeout covers a trickling body (OA-34) | v140 |
| TC-LOGO-06 | Logos (N4) | Every logo has a SOURCES row with an allowed licence; every row has a file | v140 |
| TC-LOGO-07 | Logos | `logo:add` refuses unsafe files and unclear licences without writing anything | v140 |
| TC-LOGO-08 | Logos / security | `logo:add --force` replaces exactly one SOURCES row and leaves look-alike slugs alone, without a regex built from input (CodeQL #2, OA-43) | v140 |
| TC-MIG-01 | Deploy order | Pages, feedback and publishing work if migration 0002 hasn't run (OA-25) | v140 |
| TC-SEC-06 | Security / CSP | The CSP allows Cloudflare's Web Analytics beacon (one script host, one connect host) only when `WEB_ANALYTICS` is on, never with `unsafe-inline`/`unsafe-eval` | release |

### End-to-end (Playwright, `tests/e2e/`, 6 browser projects)

| ID | What it proves |
|---|---|
| E2E-PG-01 | Each page renders with no console errors, CSP violations or horizontal overflow (Chromium, Firefox, WebKit, iPad Mini, Pixel 7, iPhone 14) |
| E2E-PG-02/03 | Unknown guide shows a helpful view; footer shows the build version |
| E2E-A11Y-01 | No serious/critical axe (WCAG 2.1 AA) violations on any page |
| E2E-FT-01..04 | Rows show key facts and open guides; search, difficulty, sort and address; no match; Enter on a single match |
| E2E-FT-05..08 | Step progress persists; section navigation opens its section and evidence opens in place; feedback once; Markdown export |
| E2E-FT-09..11 | Generation (mocked): live progress → published guide; provider failure with refund note and retry; unavailable page without a form |
| E2E-RS-01..06 | 503 retry, persistent 500 with reference + Try again + client error report, network failure, hung request timeout, 429, Cloudflare HTML 502 |
| E2E-RS-07 | A slow superseded page never overwrites the current one |
| E2E-RS-08..10 | Generation: no response, dropped stream → polling → success, daily limit without retry loop |
| E2E-RS-11..13 | Offline: saved copy labelled, unopened page explains, banner appears and clears |
| E2E-FT-12 | Every row shows its provider logo (loaded); every column starts at the same place (desktop and tablet) |
| E2E-FT-13 | The whole row opens the guide and nothing in it is cut off |
| E2E-FT-14 | A logo that fails to load falls back to the monogram |
| E2E-FT-15 | The footer is compact, its links share one row at every size and open their pages, and the version is plain text |
| E2E-TH-01 | Dark is the default whatever the OS prefers, with no console errors |
| E2E-TH-02 | Choosing Light applies at once, persists across reload, and is applied before the app script runs (no flash) |
| E2E-TH-03 | System follows the OS, including a live change; `theme-color` follows |
| E2E-TH-04 | Theme menu by keyboard: arrows move, Esc closes without changing and returns focus, End + Enter picks System (Chromium, Firefox) |
| E2E-A11Y-02 | No serious/critical axe violations on `/`, a guide and `/new` in the light theme |
| E2E-GN-01 | A pasted `/new?q=` link fills the form but never starts a run (also after reload); neither does searching; the Generate button in the app does (OA-29) |
| E2E-RC-01 | A guide with an open re-check shows the notice with both reasons; only its library row is tagged |
| E2E-LY-01 | Main content has ≥ 24 px under the header and ≥ 48 px above the footer (OA-30) |
| E2E-FT-16 | Footer version is the number only |
| E2E-SEC-01..05 | Headers + trace ids everywhere (pages, API, Markdown, logos, icon); cross-site/content-type/size/method refusals; injection attempts inert; agent markup inert, unsafe links never created and the only images are bundled logos (all engines); external links safe |

| E2E-RD-01 | 25 states × 2 themes: no sideways scrolling at 320, 375, 430, 768, 1024, 1280, 1440 and 1920 px, phone landscape and 200% zoom, and at 320 px with a wide font; menu always reachable; no axe violations of any severity at 375 and 1280 px (WCAG 2.2 AA) |
| E2E-RD-02..03 | Generation off, or no answer about it: every page still shows it, switched off, no request can be sent, and guides still work |
| E2E-RD-04..06 | Generation on: a quiet, separate action on guides. A failure on the key offers no retry and switches generation off. Progress shows only reported steps |
| E2E-RD-07..10 | First guides visible without scrolling; pasted addresses; grouped by gate; phone menu |
| E2E-RD-11 | Main journey in every project: find a provider, read the decision, finish a step, reload, open a claim, reach its source |
| E2E-RD-12..15 | Keyboard; progress saved by earlier versions; complete printed guide; reduced motion and forced colours |
| E2E-RD-16..17 | Old addresses, section and claim links, versions, Markdown, 404; Back and Forward |
| E2E-RD-18 | For each of the nine guides: every fact, claim, label, note, source, step owner and link in the guide file is on the page |
| E2E-PS-01/02 | Search by other names, addresses, spacing and sentences; suggestions for mistakes, none for a real miss |
| E2E-PS-03/04 | Untidy addresses open the guide; a missing version opens the current one and says so |
| E2E-PS-05..08 | Progress survives a new version and a second tab, tolerates damaged data, admits when it isn't saved, and can be cleared |
| E2E-PS-14..16 | The library doesn't wait for settings; *Generate* waits for the human check; blocked storage is admitted from the start |
| E2E-PS-09/10/17 | A Wi-Fi sign-in page is explained and recoverable; Markdown never replaces saved pages; a saved guide opens instead of the sign-in page; the first guide works offline |
| E2E-PS-11 | A run that was left can be found; a refused run has a way forward and keeps focus |
| E2E-PS-12/13 | Focus is never lost; fields have an edge in every contrast mode; dots agree with the word |

### Post-deploy live suite (Playwright, `tests/live/`, 6 profiles + slow network)

Runs against the deployed Worker (`LIVE_BASE_URL`; CI uses the workers.dev address because Bot Fight Mode challenges GitHub's runners on the custom domain). Read-only: no test starts a generation run.

| ID | What it proves |
|---|---|
| LIVE-PG-01 | Each page renders on production with no console errors or enforced-CSP violations and no horizontal overflow, in Chromium, Firefox, WebKit, iPad Mini, Pixel 7 and iPhone 14; the footer shows the version. The only tolerated message is Cloudflare's per-request bot-detection snippet being blocked (OA-26), recorded as an annotation; report-only messages are recorded, not failed |
| LIVE-PG-02 | Navigation, footer links and font are identical on every page |
| LIVE-FT-01 | The library lists at least 9 guides, every logo loads, the columns line up |
| LIVE-FT-02 | Search finds a guide as you type, and says so when there isn't one |
| LIVE-FT-03 | A guide shows evidence labels; its Markdown export returns `text/markdown` |
| LIVE-FT-04 | Generation is always shown, works only when `/api/config` says it's on, and never starts by itself |
| LIVE-SEC-01 | Security headers, strict CSP, trace ID and no cookies on every page and API response |
| LIVE-SEC-02 | Health, config and guides answer; config exposes no secrets |
| LIVE-SEC-03 | Wrong methods → 405, unknown API paths → 404 |
| LIVE-A11Y-01 | No serious/critical axe violations on any page in production |
| LIVE-NET-01 | On a throttled slow-mobile connection (400 ms, ~50 KB/s), the library and a guide are usable within 20 s |

### Manual checks (per release)

| ID | Check | How |
|---|---|---|
| TC-M-01 | Library, guide, generate-disabled and about pages render with no console errors | Browser preview (desktop and 375 px mobile) |
| TC-M-02 | No horizontal scroll on mobile | `document.documentElement.scrollWidth === innerWidth` |
| TC-M-03 | Live probes re-run | `npm run probe:seed` |
| TC-M-04 | Source spot-check of ≥10% of claims, timelines first | Record in `docs/engineering/VERIFICATION.md` |
| TC-M-05 | One live generation end to end (needs the API key) | `/new` → a provider not in the library → check the run log and the published guide |
| TC-M-06 | Production headers | `curl -sI https://oauth-atlas.apps.jayantgoswami.com/` |
| TC-M-07 | Offline | Open a guide, stop the server or go offline, reload: the saved copy shows with a notice; an unopened guide shows "Connection problem" with *Try again* |
| TC-M-08 | Provider failure UX | Run generation with an invalid key: `llm_auth` message, "didn't count toward your daily limit", run-log link |
| TC-M-09 | Cross-browser | Automated since v1.2.0 (E2E, five projects). By hand: Safari on a real iPhone and Samsung Internet |

## Part 3: Test results by release

### v2.2.0 (2027-01-02)

**Scope:** footer, a security review, and testing by personas. **Environment:** as v2.0.0. Generation was always mocked; no paid call was made.

| Layer | Result |
|---|---|
| Unit + regression | **117 / 117 passed**, through the same adapter (114 in v2.1.1). New: TC-FB-04, TC-FB-05, TC-ADR-01 |
| End-to-end (Playwright, 6 projects) | **553 passed, 383 skipped, 0 failed**. New: E2E-PS-01..17. Skips are single-engine checks |
| Live suite against the local build | **89 passed, 20 skipped, 0 failed** |
| Regression proof | With the old service worker put back, E2E-PS-10 fails; with the fix it passes |
| Dependencies | 456 packages checked against the npm advisory list: no high or critical left (four high fixed, `ws`); moderate and low ones are in development tools only |
| Not run | Lighthouse and Vitest itself (CI runs them); real phones; a real sign-in network; a real human check; a live run (TC-M-05) |

**Personas.** Agents, each acting as one person on a local copy. They use browsers, not real devices.

| Persona | What they tried | What came of it |
|---|---|---|
| Point-and-click beginner | Find Gmail, tick steps, give feedback, large text | OA-68, OA-70, OA-71, OA-76 |
| Product manager on a deadline | Compare times and reviews, search, share, the Markdown copy | OA-68, OA-73, OA-74, OA-77, OA-79 (open) |
| Keyboard and low-vision user | Every control without a mouse, high contrast | OA-75 |
| Senior engineer, power user | Tabs, versions, damaged data, offline, a fake Wi-Fi sign-in page, runs; then a second round on the fixed build | OA-69, OA-71, OA-72, OA-74, OA-76; the second round found ten more, all fixed |
| Attacker | Script and SQL injection, server-side requests, cross-site posts, limits, feedback | OA-70, OA-78. The injection, request and cross-site defences held |

**Tests changed because the behaviour changed.** TC-FB-01/03 set their own threshold. TC-DS-03 expects the new page cache. TC-CFG-05 and E2E-FT-15/16 expect a plain version. E2E-FT-04 no longer uses the `/` shortcut. TC-UI-06 also accepts `AbortSignal.timeout`.

### v2.1.1 (2026-12-27)

**Scope:** proprietary licence. **Environment:** as v2.0.0.

| Layer | Result |
|---|---|
| Unit + regression | **114 / 114 passed**, through the same adapter. New: TC-LIC-01 |
| End-to-end (Playwright, 6 projects) | **468 passed, 366 skipped, 0 failed** |
| Live suite against the local build | **89 passed, 20 skipped, 0 failed**. The corrected LIVE-PG-02 also passes on production (v2.1.0) in Chromium and iPhone |
| Looked at | `/licence` on desktop and phone |
| Not run | Lighthouse, `npm audit` and Vitest itself (CI runs them); real phones; a live run (TC-M-05) |

### v2.1.0 (2026-12-27)

**Scope:** generation visible but switched off, licence, privacy and disclaimer pages, compact footer. **Environment:** as v2.0.0.

| Layer | Result |
|---|---|
| Unit + regression | **113 / 113 passed**, through the same adapter |
| End-to-end (Playwright, 6 projects) | **468 passed, 366 skipped, 0 failed** |
| Accessibility | No axe violations in 25 states, both themes, at 375 and 1280 px |
| Looked at | `/new` switched off, a search with no match, and the footer, on desktop and phone |
| Not run | Lighthouse, `npm audit` and Vitest itself (CI runs them); real phones; a live run (TC-M-05) |

**Tests changed because the behaviour changed.** E2E-RD-02, 03, 05, E2E-FT-11 and LIVE-FT-04 required generation to disappear. They now require it to be visible, disabled and unable to send a request. E2E-FT-15 and TC-UI-09 follow the new footer.

### v2.0.0 (2026-12-26)

**Scope:** redesigned interface, free key check, migration `0003`. **Environment:** macOS, Node 24.22.2 (a stand-in: Node isn't installed on this Mac), Playwright 1.65.2, local Worker with a seeded database.

| Layer | Result |
|---|---|
| Unit + regression | **113 / 113 passed**, through an adapter because Vitest can't start under the stand-in. New: TC-KEY-01..10, TC-NF-01, TC-DS-01..03 |
| End-to-end (Playwright, 6 projects) | **432 passed, 330 skipped, 0 failed**. New: E2E-RD-01..18 and the tablet project. Skips are single-engine checks |
| First CI run (Linux) | Pull request 13: 428 passed, **4 failed** (E2E-RD-01, run pages 22 px too wide at 320 px, OA-62). Reproduced on the Mac with a wide font, fixed, and all six projects run again. Every other GitHub check passed, including Vitest, the dependency audit and Lighthouse |
| Accessibility | No axe violations in 22 states, both themes, at 375 and 1280 px |
| Lighthouse | 100 in every category on `/`, a guide, `/new` and `/about`, phone and desktop; layout shift 0; largest paint 1.2 to 1.5 s on a phone, 0.3 to 0.4 s on desktop |
| Documents | `check:docs` passes |
| Looked at | Screenshots of every page and state on phone and desktop, and a printed guide |
| Not run | On the Mac: `npm audit` and Vitest itself (need Node; both passed in CI). Anywhere: real phones; a live run (TC-M-05); the key check against Anthropic (tested with a scripted client); the live suite (after your push) |

**Tests changed because the design changed.** None was removed or weakened without a replacement.

| Test | Change |
|---|---|
| TC-UI-08 | Cards and dialog → rows, and no dialog |
| TC-UI-10 | Background graphic → a drawing, name and explanation for every gate type |
| E2E-FT-01, 02, 04, 12, 14 | Selectors and wording; difficulty is a select; columns must line up in every row, not only within a card row |
| E2E-FT-03, 11 | Unavailable wording; guides are listed; no form at all instead of a disabled one |
| E2E-FT-05, 06, 09, 10 | Wording; evidence opens in place instead of jumping |
| E2E-FT-13 | *See more* dialog → the whole row opens the guide and nothing is cut off |
| E2E-PG-02 | "No guide for … yet" with the guides listed |
| E2E-RS-01, 02, 07 to 12 | Selectors and wording |
| E2E-TH-01 to 04 | New background colours and row selector |
| E2E-GN-01, E2E-RC-01 | Search and generate are separate actions; tag wording |
| E2E-SEC-01, 04, 05 | The removed background is replaced by the icon; selectors. Same checks |
| LIVE-FT-01, 02, 04 | Rows; search instead of the dialog; accepts either generation state |

### v1.4.2 (2026-12-26)

**Scope:** documents moved, footer version link, document check. **Environment:** macOS, Node 24.22.2.

| Layer | Result |
|---|---|
| Unit + regression | **99 / 99 passed**, run with Node's test runner through an adapter because Vitest can't start on this Mac. Before the fix, 98: TC-FR-02 failed as in CI |
| End-to-end (Playwright, 5 projects) | **246 passed, 44 skipped, 0 failed** |
| Documents | Links, indexes, order and rollback plans pass |
| Live site, 1.4.1 at `1d0553b` | Healthy. Hidden files, unknown paths, other methods, old TLS and other origins are all refused |
| Not run | Live generation (TC-M-05). Lighthouse: no visible change |

### v1.4.1 (2026-12-10)

**Scope:** CodeQL alert #2 (OA-43) in the maintainer-only logo script; loop-based backtick counter in the Markdown export. **Environment:** as v1.4.0.

| Layer | Result |
|---|---|
| Unit + regression (Vitest) | **99 / 99 passed** (TC-LOGO-08 new; TC-MD-03/04 cover the export change) |
| End-to-end, Lighthouse | Not re-run: no UI, Worker route or asset change other than the export helper, whose output is covered by unit tests. CI runs the full suite on push |
| Post-deploy | To be recorded after your push |

### v1.4.0 (2026-12-10)

**Scope:** freshness job (N1), feedback → re-check queue (N2), per-run token budget (N3), logo promotion and licence check (N4), Dark / Light / System themes, spacing fix, semver-only footer, CodeQL alert #1 (OA-28), `/new?q=` links no longer start runs (OA-29), and the code-review fixes OA-30…OA-42. Migration `0002`.
**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, Playwright 1.65.2, wrangler 4.171.1, Lighthouse CI 0.16.1. The end-to-end server now starts from an empty local database every run (OA-41).

| Layer | Result |
|---|---|
| Unit + regression (Vitest) | **98 / 98 passed**: the 78 v1.3.1 tests + TC-MD-03/04, TC-FR-01..05, TC-FB-01..03, TC-BUD-01..03, TC-FIX-01..04, TC-LOGO-06/07, TC-MIG-01 |
| End-to-end (Playwright, 5 projects) | **246 passed, 44 skipped, 0 failed** (290 runs). New: E2E-TH-01..04, E2E-A11Y-02 (×3 pages), E2E-GN-01, E2E-RC-01, E2E-LY-01, E2E-FT-16. Updated: E2E-FT-10 and E2E-RS-10 now click *Research and write the guide*, because links no longer auto-start. New skips: TH-04 on WebKit and mobile (keyboard flow), A11Y-02 on mobile (desktop engines cover axe) |
| Accessibility | 0 serious/critical axe violations in the dark theme (E2E-A11Y-01, all pages) and the light theme (E2E-A11Y-02) |
| Security | CodeQL alert #1 fixed (TC-MD-03/04); link auto-start removed (E2E-GN-01); probe body timeout (TC-FIX-04); feedback-spam bound (TC-FB-02); security unit and E2E suites pass; `npm audit --omit=dev`: 0. gitleaks, Semgrep and CodeQL run in CI and GitHub |
| Lighthouse (desktop) | `/`, `/g/google-gmail`, `/new`, `/about`: **100** in every category; LCP 0.4 s, CLS 0 (with the extra `/theme.js` request) |
| Manual (browser preview) | Dark by default; theme menu, persistence across reload and `theme-color` update; footer `v1.4.0`; feedback "wrong" → toast "queued for a re-check" → notice on the guide (TC-M-01); `/g/github#%E0` renders without an error (OA-35) |
| Post-deploy (production, `af22dc1`) | `/api/health` 1.4.0 at `af22dc1` (matches tag `v1.4.0`); CI green on the commit (all gates incl. CodeQL); smoke **34/34**; live browser suite **65 passed**; read-only spot checks: `needs_recheck` on all 9 guides (none flagged), `recheck: null` on a guide, `/theme.js` 200, `HEAD /api/guides` 200, page served with `data-theme="dark"`; migration 0002 present remotely. CodeQL closed #1 and raised #2 (fixed in v1.4.1) |
| Not run | TC-M-05 live generation (needs spend approval), so N3 is proven only with a scripted model; the freshness job against real providers runs first in production's cron; post-deploy smoke and live suite (after your push) |

Defects found this cycle: OA-28 (CodeQL), OA-29…OA-39 (code review), OA-41 (test hermeticity), OA-42 (focus lost from the theme menu, found by the full parallel E2E run and fixed with a regression test that fails without the fix). Details in [ISSUES.md](ISSUES.md#fixed-in-v140-2026-12-10).

### v1.3.1 (2026-12-09)

**Scope:** post-deploy live browser suite, Web Analytics CSP fix (OA-27), review-period run caps, rollback plan, submission guide. Released together with portfolio v1.7.0, which features OAuth Atlas.
**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, Playwright 1.65.2, wrangler 4.171.1, Lighthouse CI 0.16.1. Live runs from this Mac (not challenged by Bot Fight Mode).

| Layer | Result |
|---|---|
| Unit + regression (Vitest) | **78 / 78 passed**: the 77 v1.3.0 tests unchanged + TC-SEC-06 |
| End-to-end (Playwright, 5 projects) | **200 passed, 35 skipped, 0 failed**, unchanged from v1.3.0 (same intentional single-engine skips). The footer disclosure wording change passed E2E-FT-15 |
| Live suite: release build (local Worker) | **68 passed, 23 skipped, 0 failed** across 6 profiles + slow network. Skips are request-level and axe checks that run once, in Chromium |
| Live suite: production before release | Every LIVE-PG-01 run failed on the CSP blocking the Cloudflare Web Analytics beacon (OA-27, fixed here) and, in some runs, on Cloudflare's bot-detection snippet (OA-26, now tolerated with an annotation). All other live tests passed. A first, unpaced run also tripped the per-visitor API rate limit ("Slow down a little"): the limit works, and the suite now runs one test at a time, 4 s apart |
| Accessibility | 0 serious/critical (E2E on 3 desktop engines; LIVE-A11Y-01 on the release build) |
| Security | TC-SEC-06 (narrow CSP allowance), LIVE-SEC-01..03, security unit and E2E suites pass. `npm audit --omit=dev`: 0. gitleaks and Semgrep run in CI |
| Lighthouse (desktop) | `/`, `/g/google-gmail`, `/new`, `/about`: 100 in every category; LCP 0.4 s, CLS 0 |
| Post-deploy | To be recorded after your push: smoke test and live suite in `smoke.yml` |

Defects found this cycle: OA-27 (beacon blocked, fixed with TC-SEC-06), OA-26 (Cloudflare bot-detection snippet blocked by CSP; accepted). Both were invisible to the local suites because Cloudflare injects these scripts only at its edge, which is the reason the live suite exists.

### v1.3.0 (2026-12-08)

**Scope:** provider logos, consistent cards with *See more* dialog, developer/agentic background, disclosures-only footer, configurable release-notes link, merged testing documentation.
**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, Playwright 1.65.2 (Chromium, Firefox, WebKit, Pixel 7, iPhone 14 projects), wrangler 4.171.1 (local workerd + seeded local D1), Lighthouse CI 0.16.1.

| Layer | Result |
|---|---|
| Unit + regression (Vitest) | **77 / 77 passed**: the 68 v1.2.0 tests unchanged (regression) + 9 new (TC-LOGO-01..05, TC-UI-08..10, TC-CFG-05) |
| End-to-end (Playwright, 5 projects) | **200 passed, 35 skipped, 0 failed** (v1.2.0: 180 passed). New: E2E-FT-12..15 in every project. Skips are the same intentional ones (server/offline checks once in Chromium; axe and keyboard on desktop) |
| Regression changes | E2E-SEC-04 "no images in main" became "the only images are bundled `/logos/` paths" (a logo is now a legitimate image); E2E-SEC-01 now also covers `/logos/github.svg` and `/bg-agents.svg`. No other test changed |
| Accessibility (axe, WCAG 2.1 AA) | 0 serious/critical on all 6 pages × 3 desktop engines, and on the open card dialog (E2E-FT-13) |
| Security | Logo safety check (TC-LOGO-02: scripts, handlers, external refs, `url()`, foreign objects, size, name), UI logo allow-list (TC-LOGO-05), https-only release-notes URL (TC-CFG-05), headers on logo/background assets (E2E-SEC-01), security unit and E2E suites all pass. `npm audit --omit=dev`: 0. gitleaks and Semgrep run in CI |
| Lighthouse (desktop) | `/` 100/100/100/100 · `/g/google-gmail` 100/100/100/100 · `/new` 100/100/100/100 · `/about` 100/100/100/100. LCP 0.4 s, TBT 0 ms, CLS 0; 59 KB (library, incl. 9 logos), 40–47 KB other pages |
| Smoke (`scripts/smoke.sh`) | Local: 32/33 (no build commit outside CI, expected); the new logo check passes |
| Manual / visual | Library, card dialog, guide header, footer checked in light and dark themes at 1280 px and 375 px; no horizontal overflow; Esc/close/backdrop close the dialog and focus returns |

Defects found this cycle: OA-24 (user report: inconsistent cards, unreadable cut-off summaries) fixed with regression tests TC-UI-08 and E2E-FT-12/13; one flaky Firefox "page crashed" run of E2E-FT-13 did not reproduce on re-run or in the full regression.

### v1.2.0 (2026-12-08)

**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, Playwright 1.65.2 (Chromium 1255, Firefox 1572, WebKit 2388), wrangler 4.171.1 (local workerd + seeded local D1), Lighthouse CI 0.16.1.

| Layer | Result |
|---|---|
| Unit + regression (Vitest) | **68 / 68 passed**: the 52 v1.1 tests unchanged (regression) + 16 new (TC-REL, TC-ERR-03..09, TC-SEC-01..05, TC-UI-05..07) |
| End-to-end (Playwright, 5 projects) | **180 passed, 35 skipped, 0 failed.** Skips are intentional: server/offline checks run once in Chromium; axe and keyboard tests on desktop only |
| Accessibility (axe, WCAG 2.1 AA) | 0 serious/critical on all 6 pages × 3 desktop engines (after fixing OA-16 and the card label mismatch) |
| Security | E2E-SEC-01..05 and TC-SEC-01..05 pass; security unit suite (11) passes; `npm audit --omit=dev`: 0 vulnerabilities. gitleaks and Semgrep run in CI |
| Lighthouse (desktop) | `/` 100/100/100/100 · `/g/google-gmail` 100/100/100/100 · `/new` 100/100/100/100 · `/about` 100/100/100/100 (perf/a11y/best-practices/SEO). LCP 0.2–0.4 s, TBT 0 ms, CLS 0, 35–41 KB per page |
| Smoke (`scripts/smoke.sh`) | Local: 31/32 (no build commit outside CI, expected). Production before deploy (v1.1.1): 31/33; the two checks for v1.2 features (build commit, `/api/client-error`) pass once v1.2.0 is deployed |

Defects found by the new suites and fixed this cycle: OA-15 (broken in-page links, pre-existing), OA-16, OA-17, OA-18, OA-19, OA-20. Each has a regression test.

### v1.1.0 (2026-12-08)

**Automated: 52 / 52 passed** (schema 10, security 11, ui 3, errors 5, pipeline 8, worker 15).

| ID | Result | Notes |
|---|---|---|
| TC-M-01 | ✅ | Desktop and 375 px rechecked after the mobile CSS changes. No horizontal overflow on the library or guide pages; the header nav doesn't overflow |
| TC-M-02 | ✅ | `scrollWidth - innerWidth = 0` at 375 px on `/` and `/g/google-gmail` |
| TC-M-07 | ✅ | Opened `/g/slack` and stopped the dev server. Reloading showed the saved copy with the offline notice. Unopened `/g/zoom` showed "Connection problem" with "You're offline and this page hasn't been saved…" and *Try again*. The cache held the shell, the 4 hashed assets and 4 API responses; older asset versions were pruned |
| TC-M-08 | ✅ | Local run with an invalid key: the Researcher step failed with `llm_auth` after 0.4 s. The error event had `retryable:false, refunded:true`; the UI showed the message, "This didn't count toward your daily limit" and a run-log link. No provider error text was exposed |
| TC-M-09 | ⏳ partial | Verified in Chromium (in-app browser). Other browsers are covered by design (no APIs newer than ES2020, a fallback message for no-module browsers) but haven't been run by hand yet |
| TC-M-05 | ⏳ pending | Needs a valid `ANTHROPIC_API_KEY` |

Defects found and fixed this cycle: OA-9 to OA-12 (see ISSUES.md).

### v1.0.0 (2026-12-08)

**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, wrangler 4.171.1 (local workerd + local D1)

#### Automated: 47 / 47 passed

| Suite | Tests | Result |
|---|---|---|
| tests/schema.test.js | 10 | ✅ pass |
| tests/security.test.js | 11 | ✅ pass |
| tests/ui.test.js | 3 | ✅ pass |
| tests/pipeline.test.js | 8 | ✅ pass |
| tests/worker.test.js | 15 | ✅ pass |

Duration ≈ 0.25 s.

#### Manual

| ID | Result | Notes |
|---|---|---|
| TC-M-01 | ✅ after fixes | The first run showed a blank page. A syntax error in `app.js` (an extra `)`) was cached by the browser for 1 h. Fixed, and added TC-UI-01 plus hashed asset URLs (TC-UI-02). A second issue: conditional guide sections (requirements, scopes, nuances, blockers) didn't render because nested arrays weren't flattened. Fixed with a `show()` helper that flattens fully. Rechecked GitHub, Gmail, Slack and Zoom guides, the library and `/new` (disabled state). |
| TC-M-02 | ✅ | 375 px: `scrollWidth 375 = innerWidth 375` on `/g/zoom` |
| TC-M-03 | ✅ with 1 expected failure | 9 providers probed. Slack `openid/connect/authorize` returns 404 (documented, not claimed). See VERIFICATION §1 |
| TC-M-04 | ✅ | 8 claims spot-checked: 2 corrected, 2 extended with nuance. See VERIFICATION §3 |
| TC-M-05 | ⏳ pending | Needs `ANTHROPIC_API_KEY` set as a Worker secret. The pipeline is covered by TC-ORC-05 with a scripted model |
| TC-M-06 | ✅ | Deployed 2026-12-08 (version d6e9576b). `/api/health` 200; 9 guides; CSP, HSTS and X-Frame-Options present; Markdown export OK; `/api/generate` returns 503 `not_configured` until the API key secret is set |

#### Defects found this cycle

See [ISSUES.md](ISSUES.md): OA-1 to OA-8 (all fixed).
