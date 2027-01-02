# Security

## Reporting a vulnerability

Please report privately through GitHub's **Security → Report a vulnerability** on this repository. Do not open a public issue. You can expect an acknowledgement within 3 business days. Include the `x-trace-id` of any request involved.

## Supported versions

| Version | Supported |
|---|---|
| 1.x | ✅ |

## Threat model

**Assets:** the Anthropic API key and spend; visitor privacy; integrity of the published guides, since developers act on them; the Worker and D1 database.

**Actors:** anonymous visitors (mostly benign), automated abusers (spend draining, scraping), people who craft inputs (prompt injection, SSRF), and hostile web pages read by the research agent.

| # | Threat | Mitigation | Test |
|---|---|---|---|
| T1 | **Spend draining**: scripted calls to `/api/generate` | Daily per-visitor and global run caps via an atomic D1 counter that **fails closed**; per-minute API rate limit; cache hits cost nothing; optional Turnstile; a free key check (v2.0.0) that turns generation off when the key does not work; `GENERATION_ENABLED` kill switch; bounded tool uses, tokens, revisions and continuations per run; **per-run token ceiling `RUN_TOKEN_BUDGET`** (v1.4.0, refunded on hit); links to `/new?q=` only pre-fill the form, so a run needs the visitor's own click (v1.4.0, OA-29) | TC-RL-01, TC-API-08, TC-API-10, TC-BUD-01..03, E2E-GN-01 |
| T2 | **Secret exposure** | The key exists only as a Worker secret. `loadConfig` stores booleans for secret presence, never values. `/api/config` is an allow-list. Logs pass through `redactDeep`. `.dev.vars` is git-ignored and the repo holds no credentials | TC-CFG-01 |
| T3 | **SSRF through the prober** (a visitor or a hostile page steers probes to internal hosts) | Probe URLs must be https on port 443 with no credentials and a public dotted hostname. IP literals, private ranges and internal TLDs are rejected. **Every redirect hop is re-checked**, with a timeout, a byte cap and a target budget. GET only, never with credentials | TC-IN-03, TC-PR-01..03 |
| T4 | **Prompt injection** from fetched pages or visitor input | Untrusted text is wrapped in tags with explicit "data, not instructions" prompts. The Researcher has only read-only server tools and cannot act. Output is schema-constrained. **The evidence gate in code** removes sources that weren't actually retrieved and off-domain step URLs, and lowers unsupported claims. The Checker can't raise claims. Injected text can at most produce a wrong *uncertain* sentence, which is visible and labelled | TC-ORC-02/03/04 |
| T5 | **Stored XSS** from model output rendered in the UI | The UI builds the DOM with `createElement` and `textContent` only, with no `innerHTML`. `href` must be https or same-site (`safeHref`). Strict CSP: `default-src 'self'`, no inline script or style, `frame-ancestors 'none'`. Markdown export escapes table syntax | TC-UI-03, TC-API-01, TC-MD-02 |
| T6 | **CSRF / cross-site POST** | Origin check on every POST (same-origin plus `CORS_ORIGINS` allow-list); JSON content type required; no cookies or ambient auth | TC-API-07 |
| T7 | **Injection into SQL** | Every query is parameterised through `repo.js`. CHECK constraints and foreign keys. Slugs are validated before lookup | TC-API-04, TC-DB-03 |
| T8 | **Privacy**: storing who searched for what | No raw IP is ever stored. Visitors are `HMAC(VISITOR_HASH_KEY, date‖ip)`, rotated daily. Query text and error messages are PII-redacted before storage. `pii.js` provides AES-GCM `encryptPII` for any future field that must keep PII. Logs are purged after 30 days | TC-API-09, TC-DB-02, TC-PII-01 |
| T9 | **Misleading guidance** (integrity) | Three evidence labels enforced in code, sources shown per claim, `last_verified`, open issues disclosed, human spot-check per release ([VERIFICATION.md](docs/engineering/VERIFICATION.md)), user feedback | TC-SCH-03/05, TC-ORC-03/05 |
| T10 | **Oversized or malformed input** | Body byte cap (413), JSON-only (415), query length cap, character allow-list, IP and scheme rejection | TC-IN-01/02, TC-API-07 |
| T11 | **Clickjacking, MIME sniffing, downgrade** | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, HSTS (2 years, preload), `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, COOP | TC-API-01 |
| T13 | **Supply chain / CI** | Lockfile and `npm ci`; Dependabot; actions and the Semgrep image pinned to exact commits, gitleaks checked against its published SHA-256 (v2.2.0); workflows have `contents: read` only; deploys run in Cloudflare Workers Builds (no deploy credentials in GitHub for normal releases); the optional manual-deploy token is a scoped secret used only by a confirmation-gated `workflow_dispatch` job; app secrets never enter CI; gitleaks + Semgrep on every push | CI |
| T14 | **Stale or poisoned offline cache** | The service worker saves only answers that carry this site's trace ID and the expected type, so a Wi-Fi sign-in page can't be stored (v2.2.0, OA-69). It caches same-origin GETs only, never POSTs or run status. Guides are network-first, and offline copies are labelled. Hashed assets are content-addressed | TC-UI-04, E2E-PS-10 |
| T16 | **Malicious or third-party images** (SVG script injection, tracking pixels, logo URLs injected through guide data) | Logos are bundled files, never fetched from providers; the build rejects SVGs with scripts, handlers, external/`javascript:` references, `url()`, foreign objects or > 12 KB; served same-origin under the CSP (`img-src 'self'`) and rendered via `<img>` (scripts can't run); the UI only accepts `/logos/<slug>.svg` paths; `PROVIDER_LOGOS` kill switch | TC-LOGO-01..05, E2E-SEC-04 |
| T15 | **Abuse of the browser error endpoint** (log flooding, log injection, PII in logs) | Same-origin only, JSON only, 2 KB cap, per-visitor API rate limit, fixed `kind` allow-list, every field validated or dropped, control characters stripped, PII redacted, logs only (no storage), kill switch `CLIENT_ERROR_REPORTING` | TC-ERR-03..06 |
| T12 | **Probe traffic seen as abuse by providers** | Few requests per run, an identifying User-Agent, and an unregistered client_id, so nothing is ever authorised | |
| T17 | **Markup injection in exported Markdown** (agent text that breaks tables, injects links, HTML or code fences in the downloaded guide; CodeQL `js/incomplete-sanitization`) | Context-aware escaping in `src/lib/markdown.js`: backslash escaped first, then table and inline markup and `< >`; code fenced with a longer backtick run than the content; link destinations https only and percent-encoded. Fixed v1.4.0 (OA-28) | TC-MD-03, TC-MD-04 |
| T18 | **Poisoned re-check signals** (spamming "wrong" to put a notice on a correct guide) | Only flags a guide for human review; never changes content. Counted per distinct daily visitor pseudonym against `FEEDBACK_RECHECK_THRESHOLD` (3 since v2.2.0; at 1, one visitor was enough, OA-70), with an IPv6 /64 network counted as one visitor; one open item per guide and reason; feedback is rate-limited like every API call; the owner can dismiss | TC-FB-01..04 |

## What agents never do

The agents **never** sign in, create accounts, accept terms, submit forms, pay, or send credentials to any provider. Every step that needs this is marked **You** in each guide. This is a deliberate safety boundary, not a missing feature.

## Security headers (all responses)

`Content-Security-Policy` (strict, nonce-free, self only, `worker-src 'self'` for the offline service worker, plus `challenges.cloudflare.com` when Turnstile is on, and only Cloudflare Web Analytics' `static.cloudflareinsights.com` / `cloudflareinsights.com` when `WEB_ANALYTICS` is on; Cloudflare's per-request bot-detection inline script stays blocked by design, OA-26) · `Strict-Transport-Security` · `X-Content-Type-Options` · `X-Frame-Options` · `Referrer-Policy` · `Permissions-Policy` · `Cross-Origin-Opener-Policy` · `traceparent` / `x-trace-id`.

## Security testing on every release

Every push and pull request runs, and a release is only tagged when all pass:

| Check | Tool | Scope |
|---|---|---|
| Secret scan | gitleaks (pre-commit on staged files; CI on full history) | Whole repository |
| Static analysis | Semgrep `p/javascript`, `p/secrets`, `p/security-audit` (ERROR fails) | `src`, `public`, `scripts` |
| Code scanning | GitHub CodeQL (repository code-scanning) | Whole repository; open alerts are logged in [ISSUES.md](docs/engineering/ISSUES.md) and fixed before the next release (alert #1 fixed in v1.4.0) |
| Dependencies | `npm audit --omit=dev --audit-level=high` | Production dependencies |
| Unit security suite | Vitest `TC-IN`, `TC-PR`, `TC-CFG`, `TC-PII`, `TC-RL`, `TC-SEC`, `TC-ERR-04` | SSRF, input, secrets, PII, limits, CSP, client error endpoint |
| HTTP security | Playwright `E2E-SEC-01..03` | Headers, CSRF/content-type/size/method refusals, injection attempts |
| Rendering security | Playwright `E2E-SEC-04/05` in every engine | Stored-XSS payloads in agent text, unsafe link schemes, `noopener` |
| Production | `scripts/smoke.sh` after each deploy and daily | Headers, CSP, refusals, TLS expiry |
| Production (browsers) | `tests/live/` after each deploy and daily (`smoke.yml`) | Headers, strict CSP and trace IDs on pages and API, no cookies, no secrets in config, refusals, enforced-CSP violations in six real browser profiles |

New endpoints, inputs, headers or rendering paths must add tests to these suites ([TESTING.md](docs/engineering/TESTING.md#release-testing-policy)).

## Dependencies

Runtime: `@anthropic-ai/sdk` only, with exact pinned versions and a lockfile committed. Dev: `wrangler`, `vitest`, `@playwright/test`, `@axe-core/playwright`, `@lhci/cli` (never shipped). CI fails on high or critical production advisories; dev-only advisories are tracked in [ISSUES.md](docs/engineering/ISSUES.md) (DEP-001).
