# Operations runbook

## Routine

| When | Task |
|---|---|
| Daily 03:17 UTC (cron) | `purge`: deletes expired counters, deletes logs and runs older than retention (freshness history after 400 days), marks `running` runs older than 1 h as `abandoned`. Then the **key check** (v2.0.0). Then the **freshness job** (v1.4.0) re-runs the live checks of up to 3 guides not checked for 7 days |
| Weekly | Review the [re-check queue](#re-check-queue): re-research or dismiss each open item |
| Each release | Follow [Releases](#releases-github-desktop--cloudflare) and the [release testing policy](TESTING.md#release-testing-policy): all CI gates green, update `CHANGELOG.md`, `docs/engineering/VERSION-HISTORY.md`, `docs/product/ROADMAP.md`, `docs/engineering/TESTING.md` (Part 3) and `docs/engineering/VERIFICATION.md` (spot-check ≥10% of claims, timelines first), tag `vX.Y.Z` |
| Daily 08:47 IST (GitHub Actions) | `smoke.yml` checks production (headers, API, caching, TLS expiry) |
| Monthly | `npm run probe:seed` to re-probe the curated library; review `feedback` comments (the queue only counts them) |

## Common tasks

**Turn generation off immediately** (cost or abuse incident): set `GENERATION_ENABLED` to `false` in `wrangler.jsonc` and run `npm run deploy`, or edit the variable in the dashboard. The library keeps working.

**Rotate the Anthropic key:** `npx wrangler secret put ANTHROPIC_API_KEY`. This needs no redeploy. The site offers generation again once its free check passes, within about an hour of the next visit.

**Rotate the visitor-hash key:** `npx wrangler secret put VISITOR_HASH_KEY`. Existing pseudonyms stop linking, which is harmless because counters are daily.

**Change models or effort:** edit the `MODEL_*` / `EFFORT_*` vars and deploy. Each run stores the models it used in `config_json` and in the guide's `meta.models`.

**Withdraw a bad guide version:**

```sql
UPDATE guide_versions SET status='withdrawn' WHERE id='<id>';
UPDATE guide_versions SET status='published' WHERE id='<previous id>';
```

**Re-research one app:** open `/g/<slug>` and choose **Research this provider again** at the end of the guide, shown only when generation works (this sends `force: true` and counts against the caps).

**Apply a schema change:** add `migrations/000N_<name>.sql` (additive only), then run `npm run db:migrate:local`, `npm test` and `npm run db:migrate:remote` before deploying code that uses it. Reads of new tables must fall back gracefully when the table is missing (see `missingV2Table` in `src/db/repo.js`, TC-MIG-01), so a late migration degrades a feature instead of breaking pages.

> **Migrations run on deploy** (since v1.4.1, OA-25): the production deploy command is `npm run deploy:ci`, which applies pending migrations and then deploys, so a failed migration stops the deploy. The build token needs *Account → D1 → Edit*. Migration `0002` was applied by hand before v1.4.0.

### Re-check queue

Guides land here when the freshness job sees a live check flip between pass and fail (`probe_changed`), or when readers report them as wrong or outdated (`feedback`). While an item is open the guide shows a **Needs re-check** notice and its library row a *Needs re-check* tag.

```sql
-- What needs attention (newest first)
SELECT a.slug, q.reason, q.signal_count, q.opened_at, q.detail_json
  FROM recheck_queue q JOIN apps a ON a.id = q.app_id
 WHERE q.status = 'open' ORDER BY q.opened_at DESC;

-- Freshness history for one guide
SELECT checked_at, outcome, probes_run, probes_changed FROM freshness_checks
 WHERE app_id = (SELECT id FROM apps WHERE slug = '<slug>') ORDER BY checked_at DESC LIMIT 10;

-- Dismiss an item after reviewing it (the guide is still right)
UPDATE recheck_queue SET status = 'dismissed', resolution = 'reviewed: <why>',
       resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE app_id = (SELECT id FROM apps WHERE slug = '<slug>') AND status = 'open';
```

Run them with `npx wrangler d1 execute oauth-atlas --remote --command "<sql>"`. Items close themselves when a new version is published (**Research this provider again**, or an updated seed) or, for `probe_changed`, when the checks recover. To re-research, open `/g/<slug>` and click **Research this provider again** (counts against the caps and costs a run).

**Freshness job.** Runs in the daily cron after the purge. Logs `freshness_done` (counts) and `freshness_changed` (per guide). Turn it off with `FRESHNESS_ENABLED=false`; it makes no model calls, so the only cost is a few outbound requests per guide.

### Promote a generated guide's logo

When a generated guide is worth keeping, add its logo so it stops showing a monogram:

```bash
npm run logo:add -- <slug> /path/to/logo.svg --source "https://… (where you got it)" --licence MIT
```

Accepted licences: MIT, CC0-1.0, Public domain, Apache-2.0, CC-BY-4.0 (see [DECISIONS D14](../product/DECISIONS.md)). The script checks the SVG (no scripts, no external references, size), copies it to `public/logos/<slug>.svg` and adds a row to `public/logos/SOURCES.md`. `--force` replaces an existing logo. The build fails if any logo lacks a SOURCES row with an accepted licence, so a hand-copied file can't slip through. Brand trademarks remain their owners'; the footer disclaimer covers nominative use.

## Releases (GitHub Desktop → Cloudflare)

The same pipeline as the portfolio site: **you commit in GitHub Desktop, Cloudflare deploys the default branch, GitHub Actions gates and verifies.**

| Stage | Where | What happens |
|---|---|---|
| Commit | GitHub Desktop | `.githooks/pre-commit` blocks `.dev.vars`/`.env` files, staged secrets (gitleaks) and failing unit/regression tests |
| Push / pull request | GitHub Actions `ci.yml` | Build gate + gitleaks (full history) + `npm audit` + bundle check · Semgrep · unit · Playwright (5 browser projects, accessibility, resilience, security) · Lighthouse budgets |
| Deploy | Cloudflare **Workers Builds** | On every commit to `oauth-atlas-main`: `npm ci`, `npm run build`, then the deploy command. `npm run deploy:ci` (additive D1 migrations, then `wrangler deploy`). Other branches aren't built: preview builds are off (OA-63) |
| Verify | GitHub Actions `smoke.yml` | Waits until `/api/health` reports the pushed commit, then runs `scripts/smoke.sh` (34 checks). Also daily at 08:47 IST |

### Making a release

1. In GitHub Desktop: **Current branch → New branch** (for example `release/1.2.0`). Review the changes, write the summary (`v1.2.0: …`) and **Commit**. The pre-commit hook runs; fix anything it reports.
2. **Publish branch**, then **Create Pull Request**. CI runs every gate on the pull request.
3. When every check is green, **Merge** the pull request on GitHub. Workers Builds deploys `oauth-atlas-main`, and `smoke.yml` confirms production runs that commit.
4. Tag the release: GitHub → **Releases → Draft a new release → tag `vX.Y.Z` on `oauth-atlas-main`**, with the CHANGELOG section as notes.
5. Record the results at the top of [TESTING.md → Part 3](TESTING.md#part-3-test-results-by-release) (see the [release testing policy](TESTING.md#release-testing-policy)), and add the release to [VERSION-HISTORY.md](VERSION-HISTORY.md).

Small fixes can be committed straight to `oauth-atlas-main` from GitHub Desktop, as on the portfolio; CI and the smoke test still run, but they can't block a deploy that has already started. Pull requests are the safer default.

### One-time setup

1. **Enable the hook in your clone** (once): `git config core.hooksPath .githooks` (already set in the existing local clone). Install `node` and `gitleaks` with Homebrew so it can run.
2. **Connect Workers Builds** (Cloudflare dashboard → **Workers & Pages → oauth-atlas → Settings → Build → Connect**): choose GitHub, repository `jayant4202/oauth-atlas`, then set
   - Production branch: `oauth-atlas-main`
   - Build command: `npm run build`
   - Deploy command: `npm run deploy:ci`
   - Previews Base → *Builds for Preview branches*: **off** (OA-63). To use previews later, add a `previews` block to `wrangler.jsonc` with a separate D1 database, and set the preview command to `npx wrangler preview`
   - Root directory: `/`
   If the migrations step fails with an authentication error, edit the build token (**Settings → Build → API token**) and add **Account · D1 · Edit**.
3. **Repository ruleset** (GitHub → Settings → Rules → Rulesets → `oauth-atlas-protection`): match the portfolio. Keep *Restrict deletions* and *Block force pushes*. **Turn off _Require signed commits_**: GitHub Desktop commits aren't signed, so the ruleset would reject them. To make CI a real gate, add *Require a pull request before merging* and *Require status checks to pass* with the `ci.yml` jobs.

### Manual deploy (fallback)

`.github/workflows/deploy-manual.yml` deploys the selected ref from GitHub Actions (**Actions → Manual deploy → Run workflow**, type `deploy`). It needs the `CLOUDFLARE_API_TOKEN` secret (Edit Cloudflare Workers template + Account · D1 · Write, 1-year expiry, no IP filter) and the `CLOUDFLARE_ACCOUNT_ID` variable. Use it only if Workers Builds is unavailable.

### Smoke test and bot protection

The `jayantgoswami.com` zone's bot protection answers **403** to GitHub-hosted runner IPs, so HTTP checks target the workers.dev address (the same deployed Worker, outside the zone; override with the `SMOKE_BASE_URL` variable). TLS and certificate checks still target the custom domain (`SITE_HOST`).

The app's own secrets (`ANTHROPIC_API_KEY`, `VISITOR_HASH_KEY`) live only in Cloudflare and never enter CI. Seeding the curated library stays manual (`npm run db:seed:remote`), so a deploy never overwrites guide data.

Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and GitHub Actions updates. CI tests each one.

## Rollback

The full procedure, kill switches and what a rollback doesn't undo are in [ROLLBACK.md](ROLLBACK.md); each release's specific plan is in [VERSION-HISTORY.md](VERSION-HISTORY.md). Quick version:

Fastest: Cloudflare dashboard → **Workers & Pages → oauth-atlas → Deployments** → pick the last good version → **Rollback**. Then revert the offending commit in GitHub Desktop (**History → right-click → Revert changes in commit**) and push, so the next build doesn't redeploy it. From a terminal:

```bash
npx wrangler deployments list
npx wrangler rollback <deployment-id>
```

D1 migrations are additive, so older code keeps working against a newer schema. Time Travel can restore D1 to a point in time: `npx wrangler d1 time-travel restore oauth-atlas --timestamp <iso>`.

## Incidents

| Symptom | Check | Fix |
|---|---|---|
| `/new` says generation is off | `/api/config` → `generation.reason` | `not_configured`: no key, or the last check failed. See `service_status` and the `key_check` log, then set a working key. `disabled_by_operator`: set the var |
| Every run fails `bad_output` | `run_failed` logs | Raise `MAX_OUTPUT_TOKENS`; check the model id is valid |
| Spike in 429 `visitor_limit` from one pseudonym | `request_log` | Expected behaviour. Consider `REQUIRE_TURNSTILE=true` |
| 5xx on every route | `wrangler tail` | Probably a D1 binding or id problem. Check `wrangler.jsonc` and `/api/health` |
| 503 `storage_unavailable` | `unhandled` logs with `code: storage_unavailable` | D1 is degraded. Pages still load; clients retry after 5 s. Check the Cloudflare status page |
| Smoke test fails "didn't report <sha>" | Workers & Pages → oauth-atlas → Builds | The build or deploy failed, or Workers Builds isn't connected |
| Spike in `client_error` logs | `wrangler tail --search client_error` | Group by `kind`, `code`, `path` and `build`; match `client_trace` to the request log |
