# Rollback plan

Every release has a rollback plan. This document is the standing procedure; each version's entry in
[VERSION-HISTORY.md](VERSION-HISTORY.md) adds a **Rollback** section saying what that release changed,
which earlier version to return to, and anything that rollback does *not* undo. Both are updated in the
same commit as the release.

## 1. When to roll back

Roll back first and investigate afterwards when any of these happens after a deploy:

| Signal | Where you see it | Decision |
|---|---|---|
| Smoke test fails on a core check (health, pages, headers, API) | GitHub → Actions → *Production smoke test* | Roll back unless the failure is clearly the test, not the site |
| Live browser suite fails on a page or browser that passed before | Same workflow, job *Live browser suite* | Roll back if visitors are affected; otherwise fix forward within the day |
| Error rate or 5xx spike | Cloudflare → Workers & Pages → oauth-atlas → Observability | Roll back |
| Security regression (missing header, CSP weakened, secret exposed) | Smoke test, live suite, or a report | Roll back **and** follow §4 if a secret is involved |
| Unexpected spend | Anthropic Console usage, `runs` table | Use a kill switch (§3) first; roll back if the cause is code |

Target: a rollback decision within 15 minutes of a failed check, and the site restored within 5 minutes
of that decision.

## 2. Code rollback (Worker)

**Fastest, no rebuild (about 1 minute):** Cloudflare dashboard → **Workers & Pages → oauth-atlas →
Deployments** → the last good version → **Rollback**. The version's code, vars and bindings return
immediately. From a terminal:

```bash
npx wrangler deployments list          # find the last good version ID
npx wrangler rollback <version-id>
```

**Make it stick:** the next push would redeploy the bad code, so also revert it on
`oauth-atlas-main`. In GitHub Desktop: **History → right-click the release commit → Revert changes in
commit → Push origin**. Workers Builds then deploys the reverted code.

## 3. Kill switches (no code change)

| Need | Switch | Effect |
|---|---|---|
| Stop all paid model calls now | `npx wrangler secret delete ANTHROPIC_API_KEY` | Generation turns off within seconds; the library keeps working |
| Turn generation off by config | `GENERATION_ENABLED` = `"false"` in `wrangler.jsonc`, then push | Same, through a normal deploy |
| Cap spend instead of stopping it | Lower `RUNS_PER_DAY_GLOBAL` / `RUNS_PER_VISITOR_PER_DAY` | Fewer runs per day; fails closed when reached |
| Stop analytics beacon (1.3.1+) | `WEB_ANALYTICS` = `"false"` | The CSP stops allowing Cloudflare's beacon host |
| Tighten the per-run cost ceiling (1.4.0+) | Lower `RUN_TOKEN_BUDGET` (min 20000) | Long runs stop earlier and are refunded |
| Stop checking the model key (2.0.0+) | `KEY_CHECK_ENABLED` = `"false"` | Generation is offered whenever a key exists, valid or not |
| Stop the freshness job (1.4.0+) | `FRESHNESS_ENABLED` = `"false"` | No more scheduled re-checks; existing notices stay until resolved or dismissed |
| Too many false "needs re-check" notices (1.4.0+) | Raise `FEEDBACK_RECHECK_THRESHOLD`, and dismiss items ([OPERATIONS → Re-check queue](OPERATIONS.md#re-check-queue)) | Fewer feedback flags; dismissed notices disappear at once |

Changing a var in the Cloudflare dashboard works immediately but is overwritten by the next deploy;
change `wrangler.jsonc` as well.

## 4. Data, secrets and settings: what a rollback does not undo

- **D1 data and schema.** A Worker rollback doesn't touch the database. Migrations are additive, so older
  code keeps working against a newer schema. To restore data, use Time Travel (30 days):
  `npx wrangler d1 time-travel info oauth-atlas` (note the bookmark before any migration), then
  `npx wrangler d1 time-travel restore oauth-atlas --timestamp <ISO time>`.
- **Migration 0002 (v1.4.0).** Leave `freshness_checks` and `recheck_queue` in place when rolling back to 1.3.x: older code never reads them, and dropping them loses the freshness history and open queue items. If you must remove them, take a Time Travel bookmark first, then `DROP TABLE recheck_queue; DROP TABLE freshness_checks;` and delete the `0002_…` row from `d1_migrations`.
- **Migration 0003 (v2.0.0).** Leave `service_status` in place when rolling back to 1.4.x: older code never reads it. It holds one row and no visitor data.
- **Browser state.** A visitor's saved theme (`oa-theme`) and step progress stay in their browser; older versions ignore the theme key.
- **Secrets.** Check **Settings → Variables and Secrets** after a rollback. If a secret leaked, rotate it at
  the provider first, then `npx wrangler secret put <NAME>`.
- **Dashboard settings** (custom domain, Bot Fight Mode, Turnstile widget, build settings) are not
  versioned. Record any change to them in [OPERATIONS.md](OPERATIONS.md) so it can be reversed by hand.

## 5. Verify the rollback

1. `curl -s https://oauth-atlas.apps.jayantgoswami.com/api/health`: `version` and `commit` match the
   version you rolled back to.
2. GitHub → Actions → *Production smoke test* → **Run workflow** (runs the smoke test and the live suite).
3. Open the site on a phone and on a desktop browser.

## 6. Record it

- [ISSUES.md](ISSUES.md): add the incident (what failed, impact, rollback time, root cause when known).
- [VERSION-HISTORY.md](VERSION-HISTORY.md): mark the version **Rolled back** in the release index with the date.
- [CHANGELOG.md](../../CHANGELOG.md): note the rollback under *Unreleased*; the fix ships as the next patch.
