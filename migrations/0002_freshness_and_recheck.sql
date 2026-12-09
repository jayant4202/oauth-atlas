-- OAuth Atlas schema v2 (v1.4.0): guide freshness checks (ROADMAP N1) and the re-check queue (N2).
-- Additive only, following the conventions in 0001_init.sql and docs/DATA-DICTIONARY.md.

-- One row per scheduled re-run of a guide's live checks (Prober, no LLM, no cost).
CREATE TABLE IF NOT EXISTS freshness_checks (
  id               TEXT PRIMARY KEY,
  app_id           TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  guide_version_id TEXT NOT NULL REFERENCES guide_versions(id) ON DELETE CASCADE,
  probes_run       INTEGER NOT NULL DEFAULT 0 CHECK (probes_run >= 0),
  probes_changed   INTEGER NOT NULL DEFAULT 0 CHECK (probes_changed >= 0),
  outcome          TEXT NOT NULL CHECK (outcome IN ('unchanged', 'changed', 'error')),
  result_json      TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
  checked_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_freshness_app_checked ON freshness_checks (app_id, checked_at DESC);

-- Guides that need a human or agent to look again. A guide shows a notice while it has an open item.
-- reason: probe_changed (freshness job) | feedback ("wrong"/"outdated" from readers)
-- status: open → resolved (a new version was published, or the checks recovered) | dismissed (owner)
CREATE TABLE IF NOT EXISTS recheck_queue (
  id               TEXT PRIMARY KEY,
  app_id           TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  guide_version_id TEXT NOT NULL REFERENCES guide_versions(id) ON DELETE CASCADE,
  reason           TEXT NOT NULL CHECK (reason IN ('probe_changed', 'feedback')),
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  signal_count     INTEGER NOT NULL DEFAULT 1 CHECK (signal_count >= 1),
  detail_json      TEXT CHECK (detail_json IS NULL OR json_valid(detail_json)),
  resolution       TEXT,
  opened_at        TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  resolved_at      TEXT
);
-- At most one open item per guide and reason; later signals bump signal_count instead.
CREATE UNIQUE INDEX IF NOT EXISTS uq_recheck_open ON recheck_queue (app_id, reason) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_recheck_status ON recheck_queue (status, opened_at);
