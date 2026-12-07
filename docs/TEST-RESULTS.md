# Test results

## v1.1.0 (2026-12-08)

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

## v1.0.0 (2026-12-08)

**Environment:** macOS (darwin arm64), Node 26.14.0, vitest 5.1.2, wrangler 4.171.1 (local workerd + local D1)

### Automated: 47 / 47 passed

| Suite | Tests | Result |
|---|---|---|
| tests/schema.test.js | 10 | ✅ pass |
| tests/security.test.js | 11 | ✅ pass |
| tests/ui.test.js | 3 | ✅ pass |
| tests/pipeline.test.js | 8 | ✅ pass |
| tests/worker.test.js | 15 | ✅ pass |

Duration ≈ 0.25 s.

### Manual

| ID | Result | Notes |
|---|---|---|
| TC-M-01 | ✅ after fixes | The first run showed a blank page. A syntax error in `app.js` (an extra `)`) was cached by the browser for 1 h. Fixed, and added TC-UI-01 plus hashed asset URLs (TC-UI-02). A second issue: conditional guide sections (requirements, scopes, nuances, blockers) didn't render because nested arrays weren't flattened. Fixed with a `show()` helper that flattens fully. Rechecked GitHub, Gmail, Slack and Zoom guides, the library and `/new` (disabled state). |
| TC-M-02 | ✅ | 375 px: `scrollWidth 375 = innerWidth 375` on `/g/zoom` |
| TC-M-03 | ✅ with 1 expected failure | 9 providers probed. Slack `openid/connect/authorize` returns 404 (documented, not claimed). See VERIFICATION §1 |
| TC-M-04 | ✅ | 8 claims spot-checked: 2 corrected, 2 extended with nuance. See VERIFICATION §3 |
| TC-M-05 | ⏳ pending | Needs `ANTHROPIC_API_KEY` set as a Worker secret. The pipeline is covered by TC-ORC-05 with a scripted model |
| TC-M-06 | ✅ | Deployed 2026-12-08 (version d6e9576b). `/api/health` 200; 9 guides; CSP, HSTS and X-Frame-Options present; Markdown export OK; `/api/generate` returns 503 `not_configured` until the API key secret is set |

### Defects found this cycle

See [ISSUES.md](ISSUES.md): OA-1 to OA-8 (all fixed).
