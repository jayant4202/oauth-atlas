# Testing and release gates

Every change goes through the same layers as the portfolio repo. They run locally with one command each, and on GitHub for every push and pull request (`.github/workflows/ci.yml`).

| Layer | Tool | What it proves | Command |
|---|---|---|---|
| Pre-commit | `.githooks/pre-commit` | No `.dev.vars`/`.env` staged, no secrets in staged changes (gitleaks), unit + regression suite passes. Runs from GitHub Desktop | automatic on commit |
| Unit + regression | Vitest | Worker routes, agents, evidence gate, maker–checker, prober SSRF guards, rate limits, PII redaction, error classification and refunds, storage failures, client error reporting, config clamping, schema and seed validity, UI static checks (68 tests) | `npm test` |
| End-to-end | Playwright on `wrangler dev` + seeded local D1 | Every page in Chromium, Firefox, WebKit, Android (Pixel 7) and iPhone 14: renders, no console errors or CSP violations, no horizontal overflow; search, filters, sort, cards, progress, feedback, generation UI (mocked) | `npm run test:e2e` |
| Resilience | Playwright request mocking | Retries on 503, persistent 500 with reference and retry, network failure, hung request timeout, 429, Cloudflare HTML 502, render race, generation with no response, dropped stream → polling, daily-limit 429, offline saved copy, offline unopened page, offline banner | part of `test:e2e` |
| Accessibility | axe-core in Playwright | No serious or critical WCAG 2.1 AA violations on any page (desktop engines) | part of `test:e2e` |
| Security (HTTP) | Playwright request API | Security headers and trace ids on every route, cross-site/content-type/size/method refusals, path and SQL injection attempts inert, no secrets in config | part of `test:e2e` |
| Security (rendering) | Playwright, all engines | Agent-written markup renders as text; `javascript:`/`data:` links never created; external links use `noopener` | part of `test:e2e` |
| Secrets | gitleaks (CI, full history) | No credentials anywhere in git history | CI only |
| Code security | Semgrep (CI) | No high-severity patterns in `src`, `public`, `scripts` (`p/javascript`, `p/secrets`, `p/security-audit`) | CI only |
| Dependencies | `npm audit` | No high or critical advisories in production dependencies | `npm run audit:prod` |
| Performance / a11y / SEO | Lighthouse CI | Accessibility ≥ 95 (error); performance, best practices, SEO ≥ 90 (warn) on `/`, a guide, `/new`, `/about` | `npm run lighthouse` |
| Bundle | `wrangler deploy --dry-run` | The Worker bundles | CI |
| Production | `scripts/smoke.sh` | 32 live checks (33 with the custom-domain TLS check in CI): health and build commit, API, Markdown, 404/405/403/415 handling, CSP and security headers, caching, service worker, manifest, TLS certificate expiry | `npm run smoke` |

## Release testing policy

These rules apply to every release, whatever its size.

1. **Security testing on every release, for every feature and fix.** CI runs gitleaks, Semgrep, `npm audit`, the security unit suite (`tests/security.test.js`, `tests/release.test.js → TC-SEC`) and the Playwright security specs on every push. A release is not tagged unless all are green. A change to an endpoint, input, header, link or rendering path must add or extend a `TC-SEC-*` / `E2E-SEC-*` test.
2. **Every bug fix ships with a test that fails without the fix.** Name it after the issue (for example `TC-UI-07 … (regression for OA-15)`), and record the issue in [ISSUES.md](ISSUES.md).
3. **Every new feature ships with unit tests and, if it is visible, an end-to-end test.** Add IDs to [TESTCASES.md](TESTCASES.md).
4. **Full regression on every change.** The whole unit suite runs on every commit (pre-commit hook) and the whole unit + end-to-end + Lighthouse suite runs in CI. No test is skipped to make a release pass; intentional single-engine skips are listed below.
5. **Record the results.** Each release adds a section to [TEST-RESULTS.md](TEST-RESULTS.md) with counts per layer, Lighthouse scores, the smoke result and defects found.

## Setup on a Mac

```bash
brew install node gitleaks            # Node 20+; gitleaks for the pre-commit secret scan
npm ci
npx playwright install                # test browsers (~400 MB, cached)
git config core.hooksPath .githooks   # enable the pre-commit hook (once per clone)
```

GitHub Desktop runs the hook too. If Node isn't installed, the hook warns and lets the commit through; CI still runs everything.

## Everyday commands

```bash
npm test               # build + unit/regression (≈1 s)
npm run test:e2e       # starts wrangler dev on :8799 with a seeded local D1, runs all browsers
npx playwright test --project=chromium   # one engine, faster
npm run lighthouse     # performance/accessibility/SEO budgets → .lighthouseci/
npm run check          # production audit + unit + e2e
npm run smoke          # live checks against production (workers.dev)
```

A failed Playwright run leaves a screenshot and trace per failure in `test-results/`. Open one with `npx playwright show-trace test-results/<test>/trace.zip`, or the HTML report with `npx playwright show-report`.

## Known test-environment limits

- **Service workers are blocked in tests by default** (`serviceWorkers: "block"`), because Playwright's request mocks can't see requests a service worker handles. The offline tests allow them and run in Chromium only, where Playwright's offline emulation reaches the service worker reliably.
- **HTTP-level security checks run once** (Chromium project); they test the server, not the browser.
- **The test server uses `ENVIRONMENT=test`**, which omits `upgrade-insecure-requests` from the CSP. WebKit applies that directive even to `http://localhost`. Production keeps it (TC-SEC-01, smoke test).
- **Live generation isn't exercised end to end in CI** (it needs a paid API key). The pipeline is unit-tested with a mocked model (TC-ORC-05) and the UI with mocked API responses (E2E-FT-09/10, E2E-RS-08/09/10).
