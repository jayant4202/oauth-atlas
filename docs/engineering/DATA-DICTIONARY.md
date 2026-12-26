# Data dictionary

Database: Cloudflare D1 (SQLite). Schema: `migrations/0001_init.sql` (v1.0.0) `migrations/0002_freshness_and_recheck.sql` (v1.4.0, additive) and `migrations/0003_service_status.sql` (v2.0.0, additive).

## Conventions (stable, so the schema can grow without breaking them)

* Tables are snake_case plurals. Columns are snake_case.
* The primary key is `id TEXT`, a prefixed random id (`app_`, `gv_`, `run_`, `step_`, `req_`, `fb_`, `src_`, `fc_`, `rq_`). Seed ids are deterministic (`gv_seed_<slug>_1`).
* Timestamps are ISO-8601 UTC `TEXT` named `*_at`. Booleans are `INTEGER` 0/1.
* JSON lives in `*_json TEXT` columns guarded by `json_valid()` CHECKs.
* Enumerations are enforced with `CHECK (col IN (…))`. To add a value, rebuild the table in a new migration.
* **Evolution is additive.** Add a new numbered migration; never edit an applied one. Guide content carries its own `schema_version`, so guide fields can change without a DB migration.
* **No raw PII.** Visitors are a daily-rotating HMAC pseudonym. Free text that could hold PII (query, error message) is redacted before insert. IPs are never stored.
* All access goes through `src/db/repo.js` with bound parameters only.

## apps

One row per provider or app. Only `deleted_at` acts as a soft-delete flag.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | TEXT PK | no | `app_…` |
| slug | TEXT UNIQUE | no | 1–60 chars, `[a-z0-9-]`. URL key `/g/<slug>` |
| name | TEXT | no | Display name, 1–120 chars |
| website | TEXT | yes | https URL |
| category | TEXT | yes | Free label, e.g. "CRM" |
| created_at / updated_at | TEXT | no | |
| deleted_at | TEXT | yes | Soft delete |

## guide_versions

Immutable guide versions. Exactly one `published` version per app is the convention, enforced by `publishGuide` in a single batch.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | TEXT PK | no | `gv_…` |
| app_id | TEXT FK→apps | no | Cascade delete |
| version | INTEGER | no | ≥1. UNIQUE(app_id, version) |
| origin | TEXT | no | `curated` \| `generated` |
| status | TEXT | no | `published` \| `superseded` \| `withdrawn` |
| schema_version | INTEGER | no | Guide JSON schema version (currently 1) |
| difficulty | TEXT | no | `easy` \| `moderate` \| `hard` \| `very_hard` |
| difficulty_score | INTEGER | no | 1–5 |
| gate_type | TEXT | no | self_serve, optional_review, required_review, security_assessment, partner_approval |
| wait_days_min/max | REAL | no | Approval wait, days |
| hands_on_hours_min/max | REAL | no | Developer effort, hours |
| claims_tested/sourced/uncertain | INTEGER | no | Denormalised counts for the library |
| content_json | TEXT | no | Full guide (see ARCHITECTURE §5). `json_valid` |
| run_id | TEXT FK→generation_runs | yes | Set null on run purge |
| last_verified | TEXT | no | Date the evidence was last checked |
| created_at | TEXT | no | |

Index: `(app_id, status, version DESC)`.

## sources

Normalised copy of each guide version's sources, for querying ("which guides cite this page?").

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | |
| guide_version_id | TEXT FK | Cascade |
| source_key | TEXT | `s1`, `p1`… as cited by claims. UNIQUE per version |
| url | TEXT | https. Indexed |
| title | TEXT | |
| kind | TEXT | `official` \| `community` \| `third_party` \| `probe` |
| retrieved_at | TEXT | |

## generation_runs

One row per live generation.

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `run_…`. Shown at `/runs/<id>` |
| trace_id | TEXT | W3C trace id |
| query_redacted | TEXT | Visitor input after PII redaction |
| query_kind | TEXT | `name` \| `url` |
| target_slug | TEXT | |
| status | TEXT | `running` \| `succeeded` \| `failed` \| `abandoned` |
| error_code / error_message | TEXT | Message is redacted |
| visitor_hash | TEXT | Daily HMAC pseudonym |
| config_json | TEXT | Models, effort and revision bound used |
| tokens_input / tokens_output / web_searches / web_fetches | INTEGER | Usage, for cost tracking |
| result_slug | TEXT | |
| started_at / finished_at | TEXT | |

## run_steps

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | |
| run_id | TEXT FK | Cascade. UNIQUE(run_id, seq) |
| seq | INTEGER | Order |
| agent | TEXT | orchestrator, researcher, prober, writer, gate, checker |
| phase | TEXT | plan, research, probe, write, gate, check, publish |
| status | TEXT | `started` \| `done` \| `failed` |
| message | TEXT | Human-readable |
| detail_json | TEXT | Counts, verdicts, changes |
| duration_ms | INTEGER | |
| span_id | TEXT | Child span of the run's trace |
| created_at | TEXT | |

## request_log

| Column | Type | Notes |
|---|---|---|
| id, trace_id, span_id, parent_span_id | TEXT | |
| method, route, path | TEXT | `route` is the logical name (e.g. `guide`); `path` has no query string |
| status, duration_ms | INTEGER | |
| client_class | TEXT | Coarse UA class (`browser` / `bot` / `other` / `unknown`), never the raw UA |
| country, colo | TEXT | From Cloudflare |
| visitor_hash | TEXT | |
| error_code | TEXT | |
| created_at | TEXT | Indexed. Purged after retention |

## usage_counters

| Column | Type | Notes |
|---|---|---|
| bucket | TEXT PK | `run:day:<date>:global`, `run:day:<date>:v:<hash>`, `api:min:<minute>:v:<hash>` |
| count | INTEGER | Atomic UPSERT … RETURNING |
| expires_at | TEXT | Purged by cron |
| updated_at | TEXT | |

## feedback

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | |
| guide_version_id | TEXT FK | Cascade |
| kind | TEXT | `helpful` \| `outdated` \| `wrong` \| `missing` |
| claim_key | TEXT | Optional claim id |
| visitor_hash | TEXT | |
| created_at | TEXT | |

## freshness_checks (v1.4.0)

One row per scheduled re-run of a guide's stored live checks (ROADMAP N1). Written by `src/agents/freshness.js` from the daily cron. Purged after 400 days.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | TEXT PK | no | |
| app_id | TEXT FK → apps | no | Cascade |
| guide_version_id | TEXT FK → guide_versions | no | The published version that was checked. Cascade |
| probes_run | INTEGER | no | ≥ 0 |
| probes_changed | INTEGER | no | Checks that moved between pass and fail (inconclusive ignored) |
| outcome | TEXT | no | `unchanged` \| `changed` \| `error` |
| result_json | TEXT (JSON) | yes | Per-check `{ id, was, now, status }`; endpoints only, no visitor data |
| checked_at | TEXT | no | Index `(app_id, checked_at DESC)` drives "due for a check" |

## recheck_queue (v1.4.0)

Guides that need someone to look again (ROADMAP N2). A guide shows a **Needs re-check** notice while it has an open item.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | TEXT PK | no | |
| app_id | TEXT FK → apps | no | Cascade |
| guide_version_id | TEXT FK → guide_versions | no | Version that was flagged. Cascade |
| reason | TEXT | no | `probe_changed` (freshness job) \| `feedback` ("wrong"/"outdated" from ≥ `FEEDBACK_RECHECK_THRESHOLD` visitors) |
| status | TEXT | no | `open` → `resolved` (new version published, or checks recovered) \| `dismissed` (owner) |
| signal_count | INTEGER | no | ≥ 1. Bumped by later signals while open |
| detail_json | TEXT (JSON) | yes | Changed check ids, or feedback kinds and counts. Never visitor hashes |
| resolution | TEXT | yes | `republished`, `recovered`, or the owner's note |
| opened_at / updated_at / resolved_at | TEXT | no / no / yes | |

Constraint: partial unique index `uq_recheck_open (app_id, reason) WHERE status = 'open'`: at most one open item per guide and reason, so `openRecheck` is an UPSERT. Index `(status, opened_at)` for the operator query.

## service_status (v2.0.0)

Whether a service the site depends on works. One row today, written by `src/agents/keycheck.js`. Holds no key and no visitor data.

| Column | Type | Null | Notes |
|---|---|---|---|
| id | TEXT PK | no | `model_key` (CHECK) |
| status | TEXT | no | `ok` \| `failed` \| `unknown` |
| reason | TEXT | yes | Error code such as `llm_auth`; never a provider message |
| last_ok_at | TEXT | yes | Last successful check. Older than `KEY_CHECK_GRACE_HOURS` counts as unavailable |
| attempted_at | TEXT | no | Claimed atomically, so many visitors cause one check |
| updated_at | TEXT | no | |
