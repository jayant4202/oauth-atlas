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
| T1 | **Spend draining**: scripted calls to `/api/generate` | Daily per-visitor and global run caps via an atomic D1 counter that **fails closed**; per-minute API rate limit; cache hits cost nothing; optional Turnstile; `GENERATION_ENABLED` kill switch; bounded tool uses, tokens, revisions and continuations per run | TC-RL-01, TC-API-08, TC-API-10 |
| T2 | **Secret exposure** | The key exists only as a Worker secret. `loadConfig` stores booleans for secret presence, never values. `/api/config` is an allow-list. Logs pass through `redactDeep`. `.dev.vars` is git-ignored and the repo holds no credentials | TC-CFG-01 |
| T3 | **SSRF through the prober** (a visitor or a hostile page steers probes to internal hosts) | Probe URLs must be https on port 443 with no credentials and a public dotted hostname. IP literals, private ranges and internal TLDs are rejected. **Every redirect hop is re-checked**, with a timeout, a byte cap and a target budget. GET only, never with credentials | TC-IN-03, TC-PR-01..03 |
| T4 | **Prompt injection** from fetched pages or visitor input | Untrusted text is wrapped in tags with explicit "data, not instructions" prompts. The Researcher has only read-only server tools and cannot act. Output is schema-constrained. **The evidence gate in code** removes sources that weren't actually retrieved and off-domain step URLs, and lowers unsupported claims. The Checker can't raise claims. Injected text can at most produce a wrong *uncertain* sentence, which is visible and labelled | TC-ORC-02/03/04 |
| T5 | **Stored XSS** from model output rendered in the UI | The UI builds the DOM with `createElement` and `textContent` only, with no `innerHTML`. `href` must be https or same-site (`safeHref`). Strict CSP: `default-src 'self'`, no inline script or style, `frame-ancestors 'none'`. Markdown export escapes table syntax | TC-UI-03, TC-API-01, TC-MD-02 |
| T6 | **CSRF / cross-site POST** | Origin check on every POST (same-origin plus `CORS_ORIGINS` allow-list); JSON content type required; no cookies or ambient auth | TC-API-07 |
| T7 | **Injection into SQL** | Every query is parameterised through `repo.js`. CHECK constraints and foreign keys. Slugs are validated before lookup | TC-API-04, TC-DB-03 |
| T8 | **Privacy**: storing who searched for what | No raw IP is ever stored. Visitors are `HMAC(VISITOR_HASH_KEY, date‖ip)`, rotated daily. Query text and error messages are PII-redacted before storage. `pii.js` provides AES-GCM `encryptPII` for any future field that must keep PII. Logs are purged after 30 days | TC-API-09, TC-DB-02, TC-PII-01 |
| T9 | **Misleading guidance** (integrity) | Three evidence labels enforced in code, sources shown per claim, `last_verified`, open issues disclosed, human spot-check per release ([VERIFICATION.md](docs/VERIFICATION.md)), user feedback | TC-SCH-03/05, TC-ORC-03/05 |
| T10 | **Oversized or malformed input** | Body byte cap (413), JSON-only (415), query length cap, character allow-list, IP and scheme rejection | TC-IN-01/02, TC-API-07 |
| T11 | **Clickjacking, MIME sniffing, downgrade** | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, HSTS (2 years, preload), `Referrer-Policy: strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`, COOP | TC-API-01 |
| T13 | **Supply chain / CI** | Lockfile and `npm ci`; Dependabot; the workflow has `contents: read` only; the Cloudflare token is a scoped GitHub secret used only in the deploy job on the default branch, never in PR runs; app secrets never enter CI | |
| T14 | **Stale or poisoned offline cache** | The service worker caches same-origin GETs only, never POSTs or run status. Guides are network-first, and offline copies are labelled. Hashed assets are content-addressed | TC-UI-04 |
| T12 | **Probe traffic seen as abuse by providers** | Few requests per run, an identifying User-Agent, and an unregistered client_id, so nothing is ever authorised | |

## What agents never do

The agents **never** sign in, create accounts, accept terms, submit forms, pay, or send credentials to any provider. Every step that needs this is marked **You** in each guide. This is a deliberate safety boundary, not a missing feature.

## Security headers (all responses)

`Content-Security-Policy` (strict, nonce-free, self only, `worker-src 'self'` for the offline service worker, plus `challenges.cloudflare.com` when Turnstile is on) · `Strict-Transport-Security` · `X-Content-Type-Options` · `X-Frame-Options` · `Referrer-Policy` · `Permissions-Policy` · `Cross-Origin-Opener-Policy` · `traceparent` / `x-trace-id`.

## Dependencies

Runtime: `@anthropic-ai/sdk` only, with exact pinned versions and a lockfile committed. Dev: `wrangler`, `vitest`. Run `npm audit` each release.
