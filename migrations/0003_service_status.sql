-- OAuth Atlas schema v3 (v2.0.0): the last result of a check on a service the site depends on.
-- Additive only, following the conventions in 0001_init.sql and docs/engineering/DATA-DICTIONARY.md.
-- One row per service. Never holds a key, any part of one, or anything derived from one.
--
-- status: ok     the last conclusive check succeeded
--         failed the service refused us (for the model key: invalid, revoked, expired or not permitted)
--         unknown no conclusive answer yet
CREATE TABLE IF NOT EXISTS service_status (
  id              TEXT PRIMARY KEY CHECK (id IN ('model_key')),
  status          TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('ok', 'failed', 'unknown')),
  reason          TEXT,               -- stable code of the last problem (llm_auth, llm_unreachable, …), or NULL
  last_ok_at      TEXT,               -- last successful check
  attempted_at    TEXT NOT NULL,      -- last attempt, successful or not (spaces out the checks)
  updated_at      TEXT NOT NULL
);
