-- OAuth Atlas schema v1 (Cloudflare D1 / SQLite). Conventions (docs/DATA-DICTIONARY.md):
--   * snake_case tables (plural) and columns; primary key `id` TEXT (prefixed random id, e.g. app_…)
--   * timestamps are ISO-8601 UTC TEXT named *_at; booleans are INTEGER 0/1
--   * JSON payloads live in *_json TEXT columns guarded by json_valid() CHECKs
--   * evolution is additive: new columns/tables via new numbered migrations, never edits to old ones;
--     guide content is versioned (guide_versions) and carries its own schema_version
--   * no raw PII is stored: visitors are a daily-rotating HMAC pseudonym, queries are redacted

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS apps (
  id            TEXT PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (length(slug) BETWEEN 1 AND 60),
  name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  website       TEXT,
  category      TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);

CREATE TABLE IF NOT EXISTS guide_versions (
  id              TEXT PRIMARY KEY,
  app_id          TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version         INTEGER NOT NULL CHECK (version >= 1),
  origin          TEXT NOT NULL CHECK (origin IN ('curated', 'generated')),
  status          TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'superseded', 'withdrawn')),
  schema_version  INTEGER NOT NULL,
  difficulty      TEXT NOT NULL CHECK (difficulty IN ('easy', 'moderate', 'hard', 'very_hard')),
  difficulty_score INTEGER NOT NULL CHECK (difficulty_score BETWEEN 1 AND 5),
  gate_type       TEXT NOT NULL,
  wait_days_min   REAL NOT NULL,
  wait_days_max   REAL NOT NULL,
  hands_on_hours_min REAL NOT NULL,
  hands_on_hours_max REAL NOT NULL,
  claims_tested   INTEGER NOT NULL DEFAULT 0,
  claims_sourced  INTEGER NOT NULL DEFAULT 0,
  claims_uncertain INTEGER NOT NULL DEFAULT 0,
  content_json    TEXT NOT NULL CHECK (json_valid(content_json)),
  run_id          TEXT REFERENCES generation_runs(id) ON DELETE SET NULL,
  last_verified   TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  UNIQUE (app_id, version)
);
CREATE INDEX IF NOT EXISTS idx_guide_versions_app_status ON guide_versions (app_id, status, version DESC);

CREATE TABLE IF NOT EXISTS sources (
  id              TEXT PRIMARY KEY,
  guide_version_id TEXT NOT NULL REFERENCES guide_versions(id) ON DELETE CASCADE,
  source_key      TEXT NOT NULL,
  url             TEXT NOT NULL,
  title           TEXT,
  kind            TEXT NOT NULL CHECK (kind IN ('official', 'community', 'third_party', 'probe')),
  retrieved_at    TEXT,
  UNIQUE (guide_version_id, source_key)
);
CREATE INDEX IF NOT EXISTS idx_sources_url ON sources (url);

CREATE TABLE IF NOT EXISTS generation_runs (
  id              TEXT PRIMARY KEY,
  trace_id        TEXT NOT NULL,
  query_redacted  TEXT NOT NULL,
  query_kind      TEXT NOT NULL CHECK (query_kind IN ('name', 'url')),
  target_slug     TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'abandoned')),
  error_code      TEXT,
  error_message   TEXT,
  visitor_hash    TEXT,
  config_json     TEXT CHECK (config_json IS NULL OR json_valid(config_json)),
  tokens_input    INTEGER NOT NULL DEFAULT 0,
  tokens_output   INTEGER NOT NULL DEFAULT 0,
  web_searches    INTEGER NOT NULL DEFAULT 0,
  web_fetches     INTEGER NOT NULL DEFAULT 0,
  result_slug     TEXT,
  started_at      TEXT NOT NULL,
  finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_started ON generation_runs (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_runs_status ON generation_runs (status, started_at);

CREATE TABLE IF NOT EXISTS run_steps (
  id              TEXT PRIMARY KEY,
  run_id          TEXT NOT NULL REFERENCES generation_runs(id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  agent           TEXT NOT NULL,
  phase           TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('started', 'done', 'failed')),
  message         TEXT NOT NULL,
  detail_json     TEXT CHECK (detail_json IS NULL OR json_valid(detail_json)),
  duration_ms     INTEGER,
  span_id         TEXT,
  created_at      TEXT NOT NULL,
  UNIQUE (run_id, seq)
);

CREATE TABLE IF NOT EXISTS request_log (
  id              TEXT PRIMARY KEY,
  trace_id        TEXT NOT NULL,
  span_id         TEXT NOT NULL,
  parent_span_id  TEXT,
  method          TEXT NOT NULL,
  route           TEXT NOT NULL,
  path            TEXT NOT NULL,
  status          INTEGER NOT NULL,
  duration_ms     INTEGER NOT NULL,
  client_class    TEXT,
  country         TEXT,
  colo            TEXT,
  visitor_hash    TEXT,
  error_code      TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_log_created ON request_log (created_at);
CREATE INDEX IF NOT EXISTS idx_request_log_trace ON request_log (trace_id);

CREATE TABLE IF NOT EXISTS usage_counters (
  bucket          TEXT PRIMARY KEY,   -- e.g. run:day:2026-12-08:global, run:day:2026-12-08:v:<hash>, api:min:<minute>:v:<hash>
  count           INTEGER NOT NULL DEFAULT 0,
  expires_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_counters_expires ON usage_counters (expires_at);

CREATE TABLE IF NOT EXISTS feedback (
  id              TEXT PRIMARY KEY,
  guide_version_id TEXT NOT NULL REFERENCES guide_versions(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('helpful', 'outdated', 'wrong', 'missing')),
  claim_key       TEXT,
  visitor_hash    TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_guide ON feedback (guide_version_id, kind);
