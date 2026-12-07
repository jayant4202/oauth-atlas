# Issues log

| ID | Found | Severity | Status | Summary | Resolution |
|---|---|---|---|---|---|
| OA-1 | 2026-12-08 | High (integrity) | Fixed | The authorize probe marked Slack's OIDC endpoint "live" although it returned 404 | `classifyAuthorize`: 404/410/5xx fail, 429 inconclusive; claims reworded. TC-PR-04 |
| OA-2 | 2026-12-08 | Medium (integrity) | Fixed | "Invalid client" detection was triggered by our own echoed `client_id` | Strip `client_id=` before matching. TC-PR-04 |
| OA-3 | 2026-12-08 | Medium (security) | Fixed | `parseAppQuery` accepted `http://localhost:8787` and `169.254.169.254` as names | IP-literal and non-public-scheme rejection. TC-IN-02 |
| OA-4 | 2026-12-08 | Low | Fixed | `problem()` dropped the `retry-after` header | Added a headers parameter |
| OA-5 | 2026-12-08 | High (availability) | Fixed | Blank UI: syntax error in `app.js`, then the broken file was cached for 1 h | Fixed the paren; hashed asset URLs; TC-UI-01/02 |
| OA-6 | 2026-12-08 | High (content) | Fixed | Requirements, scopes, nuances and blockers sections silently missing from guide pages | `show()` flattens nested arrays; `h()` flattens fully |
| OA-7 | 2026-12-08 | Medium (content) | Fixed | Two timeline claims were wrong against their sources (Google, Zoom); one claim about a date now past (Salesforce) | Seeds corrected. See VERIFICATION §2 |
| OA-8 | 2026-12-08 | Low (UX) | Fixed | Wait label rendered as "<1–13 weeks" | Shows "3 days – 13 weeks" |

## Known limitations (open)

| ID | Summary | Plan |
|---|---|---|
| OA-L1 | A run is tied to the open connection; closing the tab may stop it (it is marked `abandoned` by cron) | Queue- or Workflow-based runner (ROADMAP) |
| OA-L2 | No per-run dollar ceiling, only run-count caps | Token-budget guard using `usage` between stages |
| OA-L3 | Slack OIDC authorize can't be verified with an unauthenticated probe | Accept, or add a browser-based probe |
| OA-L4 | Policy claims can only be `sourced`, never `tested` | By design; human spot-checks each release |
