# Setup

## Local development

```bash
npm ci
npm test                    # builds assets + seed, runs all suites
npm run db:migrate:local
npm run db:seed:local
npm run dev                 # wrangler dev on http://localhost:8787
git config core.hooksPath .githooks   # pre-commit hook: secrets + tests (works in GitHub Desktop)
```

Testing (browsers, accessibility, resilience, security, Lighthouse) is described in [TESTING.md](TESTING.md).

Optional `.dev.vars` (git-ignored; copy from `.dev.vars.example`):

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Enables live generation. Without it the library still works and `/new` explains generation is off |
| `VISITOR_HASH_KEY` | HMAC key for visitor pseudonyms. If unset, a per-isolate random key is used (pseudonyms then don't survive restarts) |
| `TURNSTILE_SECRET` | Only when `REQUIRE_TURNSTILE=true` |

## Deploy to Cloudflare

These steps run in your own terminal with your own login. Nothing here needs a credential committed to the repo.

```bash
npx wrangler login
npx wrangler d1 create oauth-atlas          # copy the database_id into wrangler.jsonc
npm run db:migrate:remote
npm run db:seed:remote
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put VISITOR_HASH_KEY    # any long random string, e.g. `openssl rand -base64 32`
npm run deploy
```

Then attach the custom domain. In the Cloudflare dashboard, go to **Workers & Pages → oauth-atlas → Settings → Domains & Routes → Add → Custom domain** and enter `oauth-atlas.apps.jayantgoswami.com`. Or add it to `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "oauth-atlas.apps.jayantgoswami.com", "custom_domain": true }]
```

Optional bot protection: create a Turnstile widget for that hostname, set `TURNSTILE_SITE_KEY` (var) and `TURNSTILE_SECRET` (secret), and set `REQUIRE_TURNSTILE=true`.

Smoke test after deploying:

```bash
curl -s https://oauth-atlas.apps.jayantgoswami.com/api/health
curl -s https://oauth-atlas.apps.jayantgoswami.com/api/config   # generation.enabled should be true
```

## Configuration

All settings are Worker **vars** (`wrangler.jsonc → vars`) read only through `src/config.js`. Out-of-range values are clamped.

| Var | Default | Range | Effect |
|---|---|---|---|
| `APP_NAME` | OAuth Atlas | | Display name |
| `PUBLIC_ORIGIN` | (empty) | | Canonical public origin, for operators. Same-origin checks use the request host, so preview URLs keep working |
| `ENVIRONMENT` | development | | Shown in logs. Only `production` adds `upgrade-insecure-requests` to the CSP (WebKit applies it to http://localhost) |
| `MODEL_RESEARCHER` / `MODEL_WRITER` / `MODEL_CHECKER` | claude-opus-5-5 | | Model per agent |
| `EFFORT_RESEARCHER` / `EFFORT_WRITER` / `EFFORT_CHECKER` | medium / medium / high | low…max | `output_config.effort` per agent |
| `USE_SERVER_FALLBACKS` | true | | Server-side model fallbacks when a model is overloaded |
| `MAX_OUTPUT_TOKENS` | 16000 | 1024–64000 | Per agent call |
| `RESEARCH_MAX_SEARCHES` | 6 | 1–20 | `max_uses` for web_search |
| `RESEARCH_MAX_FETCHES` | 8 | 1–20 | `max_uses` for web_fetch |
| `MAX_PAUSE_CONTINUATIONS` | 3 | 0–10 | Continuations of a `pause_turn` |
| `CHECKER_MAX_REVISIONS` | 1 | 0–3 | Maker–checker rounds |
| `LLM_TIMEOUT_MS` | 240000 | 10s–10min | Per agent call |
| `PROBE_TIMEOUT_MS` | 6000 | 1–20 s | Per probe request |
| `PROBE_MAX_BYTES` | 262144 | 4 KiB–2 MiB | Max body read per probe |
| `PROBE_MAX_TARGETS` | 12 | 1–40 | Probes per run |
| `PROBE_USER_AGENT` | OAuthAtlasProbe/1.0 … | | Identifies probe traffic |
| `MAX_QUERY_LENGTH` | 120 | 10–500 | Input cap |
| `RUNS_PER_VISITOR_PER_DAY` | 5 (production: 1) | 0–1000 | Per-pseudonym generation cap. Runs that fail for reasons outside the visitor's control are refunded |
| `RUNS_PER_DAY_GLOBAL` | 40 (production: 10) | 0–100000 | Global daily cap (spend ceiling) |
| `API_REQUESTS_PER_VISITOR_PER_MINUTE` | 60 | 1–10000 | API rate limit |
| `GENERATION_ENABLED` | true | | Kill switch for live generation |
| `REQUIRE_TURNSTILE` | false | | Require Turnstile on generate |
| `TURNSTILE_SITE_KEY` | (empty) | | Public site key |
| `GUIDE_CACHE_DAYS` | 30 | 0–365 | Reuse a guide newer than this instead of re-running |
| `REQUEST_LOG_ENABLED` | true | | Write `request_log` rows |
| `REQUEST_LOG_RETENTION_DAYS` | 30 | 1–400 | Purge horizon for logs and runs |
| `LIBRARY_PAGE_SIZE` | 100 | 10–500 | Library list size |
| `CORS_ORIGINS` | (empty) | | Comma-separated extra origins allowed to POST |
| `CLIENT_ERROR_REPORTING` | true | | Browser error reports to `/api/client-error` (structured logs only, PII-redacted) |
| `CLIENT_TIMEOUT_MS` | 15000 | 3000–60000 | Browser request timeout (GETs retry; a hung request retries once) |
| `PROVIDER_LOGOS` | true | | Show bundled provider logos (`public/logos/<slug>.svg`); off → monograms |
| `WEB_ANALYTICS` | false (production: true) | | Allow Cloudflare's cookieless Web Analytics beacon in the CSP (`static.cloudflareinsights.com` script, `cloudflareinsights.com` connect). Turn on only if the zone injects the beacon |
| `RUN_TOKEN_BUDGET` | 500000 | 20000–5000000 | Input + output tokens one run may use across all agents. Checked before every model call; a run that reaches it stops with `budget_exceeded` and is refunded |
| `FRESHNESS_ENABLED` | true | | Daily freshness job (re-runs stored live checks; no model calls) |
| `FRESHNESS_INTERVAL_DAYS` | 7 | 1–90 | Re-check a guide when its last check is older than this |
| `FRESHNESS_GUIDES_PER_RUN` | 3 | 1–25 | Guides checked per daily cron run |
| `FRESHNESS_PROBES_PER_GUIDE` | 8 | 1–20 | Live checks re-run per guide |
| `FEEDBACK_RECHECK_THRESHOLD` | 1 | 1–100 | Distinct visitors reporting "wrong"/"outdated" on one version before it is queued for re-check |
| `KEY_CHECK_ENABLED` | true | | Offer generation only after a free check that the model key works. Off: a key that exists counts as working |
| `KEY_CHECK_INTERVAL_HOURS` | 24 | 1–168 | Check again when the last good answer is older than this |
| `KEY_CHECK_RETRY_MINUTES` | 60 | 10–1440 | Least time between checks while the key isn't known to work |
| `KEY_CHECK_GRACE_HOURS` | 48 | 2–336 | How long a good answer stands when Anthropic can't be reached |
| `KEY_CHECK_TIMEOUT_MS` | 10000 | 1000–30000 | Timeout of the check |
| `RELEASE_NOTES_URL` | GitHub `docs/engineering/VERSION-HISTORY.md` | https only | Where the footer version links |

**Secrets** (never vars): `ANTHROPIC_API_KEY`, `VISITOR_HASH_KEY`, `TURNSTILE_SECRET`.

## Updating the curated library

1. Edit or add `seed/guides/<slug>.json`. The format matches what the Writer produces, plus `_probe` targets and `meta`.
2. `npm run probe:seed` runs live probes and sets `tested` only where a probe passed.
3. `npm test`: TC-SCH-01 validates every seed with the production validator.
4. `npm run db:seed:remote`. The seed is an idempotent upsert: it updates curated version 1 of each app, keeps its feedback, freshness history and re-check items, and leaves a newer published (generated) version in place.
5. Record what changed in `CHANGELOG.md` and `docs/engineering/VERIFICATION.md`.
