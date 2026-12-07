# Operations runbook

## Routine

| When | Task |
|---|---|
| Daily 03:17 UTC (cron) | `purge`: deletes expired counters, deletes logs and runs older than retention, marks `running` runs older than 1 h as `abandoned` |
| Each release | `npm test`, update `CHANGELOG.md`, `docs/TEST-RESULTS.md` and `docs/VERIFICATION.md` (spot-check ≥10% of claims, timelines first), tag `vX.Y.Z` |
| Monthly | `npm run probe:seed` to re-probe the curated library; review `feedback` for outdated or wrong flags |

## Common tasks

**Turn generation off immediately** (cost or abuse incident): set `GENERATION_ENABLED` to `false` in `wrangler.jsonc` and run `npm run deploy`, or edit the variable in the dashboard. The library keeps working.

**Rotate the Anthropic key:** `npx wrangler secret put ANTHROPIC_API_KEY`. This takes effect on the next request and needs no redeploy.

**Rotate the visitor-hash key:** `npx wrangler secret put VISITOR_HASH_KEY`. Existing pseudonyms stop linking, which is harmless because counters are daily.

**Change models or effort:** edit the `MODEL_*` / `EFFORT_*` vars and deploy. Each run stores the models it used in `config_json` and in the guide's `meta.models`.

**Withdraw a bad guide version:**

```sql
UPDATE guide_versions SET status='withdrawn' WHERE id='<id>';
UPDATE guide_versions SET status='published' WHERE id='<previous id>';
```

**Re-research one app:** open `/g/<slug>` and click **Re-research** (this sends `force: true` and counts against the caps).

**Apply a schema change:** add `migrations/000N_<name>.sql` (additive only), then run `npm run db:migrate:local`, `npm test` and `npm run db:migrate:remote` before deploying code that uses it.

## Continuous deployment

`.github/workflows/ci-deploy.yml` runs on every pull request and push:

| Trigger | What runs |
|---|---|
| Pull request | `npm ci` → `npm test` (all suites) → bundle dry-run |
| Push to `oauth-atlas-main` | The same tests, then D1 migrations (`--remote`), `wrangler deploy`, and a smoke test of `/api/health` and `/api/guides` on the workers.dev URL (see below) |
| Manual | **Actions → CI / Deploy → Run workflow** |

Deploys are serialised (`concurrency: production-deploy`) and run in the GitHub `production` environment. You can add required reviewers to that environment for a manual approval gate.

**One-time setup** (repository **Settings → Secrets and variables → Actions**):

1. Variable `CLOUDFLARE_ACCOUNT_ID` (already set).
2. Secret `CLOUDFLARE_API_TOKEN`: in the Cloudflare dashboard go to **My Profile → API Tokens → Create Token** and pick the **Edit Cloudflare Workers** template. In the **Account policy**, add **D1 · Write** (older dashboards call it *Edit*). Keep the account policy on your account and the zone policy on `jayantgoswami.com`. Set an expiry (1 year), leave IP filtering empty (GitHub runner IPs change), then add the token as the secret. Never commit it. When it expires, deploys fail at the migrations step with an authentication error: create a new token and replace the secret.
3. Optional variables: `SMOKE_BASE_URL` (default `https://oauth-atlas.jayantg341.workers.dev`) and `PUBLIC_URL` (default the custom domain).

**Why the smoke test uses workers.dev:** the `jayantgoswami.com` zone's bot protection answers **403** to GitHub-hosted runner IPs, so a check against the custom domain fails even when the site is healthy. workers.dev serves the same deployed version without the zone's rules. The custom domain is still checked, but a non-200 there only produces a warning.

The app's own secrets (`ANTHROPIC_API_KEY`, `VISITOR_HASH_KEY`) live only in Cloudflare and are not touched by CI. Seeding the curated library stays a manual step (`npm run db:seed:remote`), so a deploy never overwrites guide data.

Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and GitHub Actions updates. CI tests each one.

## Rollback

```bash
npx wrangler deployments list
npx wrangler rollback <deployment-id>
```

D1 migrations are additive, so older code keeps working against a newer schema. Time Travel can restore D1 to a point in time: `npx wrangler d1 time-travel restore oauth-atlas --timestamp <iso>`.

## Incidents

| Symptom | Check | Fix |
|---|---|---|
| `/new` says generation is off | `/api/config` → `generation.reason` | `not_configured`: set the key secret. `disabled_by_operator`: set the var |
| Every run fails `bad_output` | `run_failed` logs | Raise `MAX_OUTPUT_TOKENS`; check the model id is valid |
| Spike in 429 `visitor_limit` from one pseudonym | `request_log` | Expected behaviour. Consider `REQUIRE_TURNSTILE=true` |
| 5xx on every route | `wrangler tail` | Probably a D1 binding or id problem. Check `wrangler.jsonc` and `/api/health` |
