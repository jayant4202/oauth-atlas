// Data access. All SQL lives here and uses bound parameters only (no string-built SQL).

import { evidenceSummary } from "../lib/guide-schema.js";
import { redactPII } from "../lib/pii.js";
import { randomHex } from "../lib/trace.js";

export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${randomHex(6)}`;
const nowIso = () => new Date().toISOString();

/**
 * True when a query failed only because a v1.4.0 table (migration 0002) doesn't exist yet. Reads then
 * fall back to the pre-1.4.0 behaviour, so deploying the code before the migration can't break the
 * library or guide pages (see docs/engineering/OPERATIONS.md → Release, OA-25).
 */
export const missingV2Table = (e) => /no such table: (recheck_queue|freshness_checks)/i.test(String(e?.message || e));

export function makeRepo(db) {
  return {
    async listGuides({ limit = 100 } = {}) {
      try {
        return await this.listGuidesV2({ limit });
      } catch (e) {
        if (!missingV2Table(e)) throw e;
        const { results } = await db.prepare(
          `SELECT a.slug, a.name, a.category, a.website, g.version, g.origin, g.difficulty, g.difficulty_score,
                  g.gate_type, g.wait_days_min, g.wait_days_max, g.hands_on_hours_min, g.hands_on_hours_max,
                  g.claims_tested, g.claims_sourced, g.claims_uncertain, g.last_verified,
                  json_extract(g.content_json, '$.summary') AS summary, 0 AS needs_recheck
             FROM apps a
             JOIN guide_versions g ON g.app_id = a.id AND g.status = 'published'
            WHERE a.deleted_at IS NULL
            ORDER BY g.origin = 'curated' DESC, a.name COLLATE NOCASE
            LIMIT ?`,
        ).bind(limit).all();
        return results;
      }
    },

    async listGuidesV2({ limit = 100 } = {}) {
      const { results } = await db.prepare(
        `SELECT a.slug, a.name, a.category, a.website, g.version, g.origin, g.difficulty, g.difficulty_score,
                g.gate_type, g.wait_days_min, g.wait_days_max, g.hands_on_hours_min, g.hands_on_hours_max,
                g.claims_tested, g.claims_sourced, g.claims_uncertain, g.last_verified,
                json_extract(g.content_json, '$.summary') AS summary,
                EXISTS (SELECT 1 FROM recheck_queue q WHERE q.app_id = a.id AND q.status = 'open') AS needs_recheck
           FROM apps a
           JOIN guide_versions g ON g.app_id = a.id AND g.status = 'published'
          WHERE a.deleted_at IS NULL
          ORDER BY g.origin = 'curated' DESC, a.name COLLATE NOCASE
          LIMIT ?`,
      ).bind(limit).all();
      return results;
    },

    async getGuide(slug, version = null) {
      const row = await db.prepare(
        `SELECT a.id AS app_id, a.slug, g.id AS guide_version_id, g.version, g.content_json, g.created_at, g.status
           FROM apps a JOIN guide_versions g ON g.app_id = a.id
          WHERE a.slug = ? AND a.deleted_at IS NULL
            AND (${version == null ? "g.status = 'published'" : "g.version = ? AND g.status <> 'withdrawn'"})
          ORDER BY g.version DESC LIMIT 1`,
      ).bind(...(version == null ? [slug] : [slug, version])).first();
      if (!row) return null;
      const versions = await db.prepare(
        `SELECT g.version, g.origin, g.status, g.created_at FROM apps a JOIN guide_versions g ON g.app_id = a.id
          WHERE a.slug = ? AND a.deleted_at IS NULL AND g.status <> 'withdrawn' ORDER BY g.version DESC LIMIT 20`,
      ).bind(slug).all();
      const rechecks = await db.prepare(
        `SELECT q.reason, q.signal_count, q.opened_at FROM recheck_queue q JOIN apps a ON a.id = q.app_id
          WHERE a.slug = ? AND q.status = 'open' ORDER BY q.opened_at`,
      ).bind(slug).all().then((r) => r.results, (e) => { if (missingV2Table(e)) return []; throw e; });
      return { ...row, guide: JSON.parse(row.content_json), versions: versions.results, rechecks };
    },

    /** Name, summary and current version of a guide, or null. One small read, for the page's title. */
    async guideHead(slug) {
      return db.prepare(
        `SELECT a.name, g.version, json_extract(g.content_json, '$.summary') AS summary
           FROM apps a JOIN guide_versions g ON g.app_id = a.id AND g.status = 'published'
          WHERE a.slug = ? AND a.deleted_at IS NULL LIMIT 1`,
      ).bind(slug).first();
    },

    async guideAgeDays(slug) {
      const row = await db.prepare(
        `SELECT g.created_at FROM apps a JOIN guide_versions g ON g.app_id = a.id
          WHERE a.slug = ? AND a.deleted_at IS NULL AND g.status = 'published' ORDER BY g.version DESC LIMIT 1`,
      ).bind(slug).first();
      return row ? (Date.now() - Date.parse(row.created_at)) / 86400000 : null;
    },

    /** Publishes a guide as the next version for its app (creating the app if needed). Atomic batch. */
    async publishGuide(guide, { origin, runId = null }) {
      const slug = guide.app.slug;
      const ts = nowIso();
      const existing = await db.prepare("SELECT id FROM apps WHERE slug = ?").bind(slug).first();
      const appId = existing?.id || newId("app");
      const maxV = existing
        ? (await db.prepare("SELECT COALESCE(MAX(version),0) AS v FROM guide_versions WHERE app_id = ?").bind(appId).first()).v
        : 0;
      const gvId = newId("gv");
      const ev = evidenceSummary(guide);
      const stmts = [];
      if (!existing) {
        stmts.push(db.prepare("INSERT INTO apps (id, slug, name, website, category, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
          .bind(appId, slug, guide.app.name, guide.app.website, guide.app.category || null, ts, ts));
      } else {
        stmts.push(db.prepare("UPDATE apps SET name = ?, website = ?, category = ?, updated_at = ? WHERE id = ?")
          .bind(guide.app.name, guide.app.website, guide.app.category || null, ts, appId));
      }
      stmts.push(db.prepare("UPDATE guide_versions SET status = 'superseded' WHERE app_id = ? AND status = 'published'").bind(appId));
      stmts.push(db.prepare(
        `INSERT INTO guide_versions (id, app_id, version, origin, status, schema_version, difficulty, difficulty_score, gate_type,
           wait_days_min, wait_days_max, hands_on_hours_min, hands_on_hours_max, claims_tested, claims_sourced, claims_uncertain,
           content_json, run_id, last_verified, created_at)
         VALUES (?,?,?,?, 'published', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(gvId, appId, maxV + 1, origin, guide.meta.schema_version, guide.difficulty.level, guide.difficulty.score, guide.gate.type,
        guide.time.approval_wait.min_days, guide.time.approval_wait.max_days, guide.time.hands_on.min_hours, guide.time.hands_on.max_hours,
        ev.tested, ev.sourced, ev.uncertain, JSON.stringify(guide), runId, guide.meta.last_verified, ts));
      // Publishing must never fail because migration 0002 hasn't run yet (OA-25): resolve queue items only if the table exists.
      const hasQueue = await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'recheck_queue'").first();
      if (hasQueue) stmts.push(db.prepare(
        "UPDATE recheck_queue SET status = 'resolved', resolution = 'republished', resolved_at = ?, updated_at = ? WHERE app_id = ? AND status = 'open'",
      ).bind(ts, ts, appId));
      for (const s of guide.sources || []) {
        stmts.push(db.prepare("INSERT INTO sources (id, guide_version_id, source_key, url, title, kind, retrieved_at) VALUES (?,?,?,?,?,?,?)")
          .bind(newId("src"), gvId, s.id, s.url, s.title || null, s.kind, s.retrieved_at || null));
      }
      await db.batch(stmts);
      return { slug, version: maxV + 1, guideVersionId: gvId };
    },

    async createRun({ traceId, query, kind, slug, visitorHash, config }) {
      const id = newId("run");
      await db.prepare(
        `INSERT INTO generation_runs (id, trace_id, query_redacted, query_kind, target_slug, status, visitor_hash, config_json, started_at)
         VALUES (?,?,?,?,?, 'running', ?,?,?)`,
      ).bind(id, traceId, redactPII(query).slice(0, 200), kind, slug, visitorHash, JSON.stringify(config), nowIso()).run();
      return id;
    },

    async addStep(runId, seq, evt, spanId) {
      await db.prepare(
        `INSERT INTO run_steps (id, run_id, seq, agent, phase, status, message, detail_json, duration_ms, span_id, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(newId("step"), runId, seq, evt.agent, evt.phase, evt.status, String(evt.message).slice(0, 500),
        evt.detail ? JSON.stringify(evt.detail).slice(0, 8000) : null, evt.duration_ms ?? null, spanId || null, nowIso()).run();
    },

    async finishRun(runId, { status, errorCode = null, errorMessage = null, usage = null, resultSlug = null }) {
      await db.prepare(
        `UPDATE generation_runs SET status = ?, error_code = ?, error_message = ?, tokens_input = ?, tokens_output = ?,
           web_searches = ?, web_fetches = ?, result_slug = ?, finished_at = ? WHERE id = ?`,
      ).bind(status, errorCode, errorMessage ? redactPII(String(errorMessage)).slice(0, 300) : null,
        usage?.input_tokens || 0, usage?.output_tokens || 0, usage?.web_search_requests || 0, usage?.web_fetch_requests || 0,
        resultSlug, nowIso(), runId).run();
    },

    async getRun(runId) {
      const run = await db.prepare(
        `SELECT id, trace_id, target_slug, status, error_code, error_message, result_slug, started_at, finished_at,
                tokens_input, tokens_output, web_searches, web_fetches FROM generation_runs WHERE id = ?`,
      ).bind(runId).first();
      if (!run) return null;
      const { results } = await db.prepare(
        "SELECT seq, agent, phase, status, message, detail_json, duration_ms, created_at FROM run_steps WHERE run_id = ? ORDER BY seq",
      ).bind(runId).all();
      return { ...run, steps: results.map((s) => ({ ...s, detail: s.detail_json ? JSON.parse(s.detail_json) : null, detail_json: undefined })) };
    },

    async recentRuns(limit = 20) {
      const { results } = await db.prepare(
        `SELECT id, target_slug, status, error_code, result_slug, started_at, finished_at, tokens_input, tokens_output
           FROM generation_runs ORDER BY started_at DESC LIMIT ?`,
      ).bind(limit).all();
      return results;
    },

    /** Atomically increments a counter and returns the new value. */
    async increment(bucket, ttlSeconds) {
      const ts = nowIso();
      const exp = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      const row = await db.prepare(
        `INSERT INTO usage_counters (bucket, count, expires_at, updated_at) VALUES (?, 1, ?, ?)
         ON CONFLICT(bucket) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at
         RETURNING count`,
      ).bind(bucket, exp, ts).first();
      return row.count;
    },

    async decrement(bucket) {
      await db.prepare("UPDATE usage_counters SET count = MAX(count - 1, 0) WHERE bucket = ?").bind(bucket).run();
    },

    /** Last known state of a service the site depends on, or null (table `service_status`, v2.0.0). */
    async serviceStatus(id) {
      return db.prepare("SELECT status, reason, last_ok_at, attempted_at FROM service_status WHERE id = ?").bind(id).first();
    },

    /** Claims the next check: true for exactly one caller, whoever still sees `previous` as the last attempt. */
    async claimServiceCheck(id, previous, at) {
      const row = await db.prepare(
        `INSERT INTO service_status (id, status, attempted_at, updated_at) VALUES (?, 'unknown', ?, ?)
         ON CONFLICT(id) DO UPDATE SET attempted_at = excluded.attempted_at, updated_at = excluded.updated_at
           WHERE service_status.attempted_at = ?
         RETURNING id`,
      ).bind(id, at, at, previous).first();
      return Boolean(row);
    },

    /** Stores a result. status null keeps the last verdict and only notes why the check was inconclusive. */
    async recordServiceStatus(id, { status, reason = null, at }) {
      await db.prepare(
        `INSERT INTO service_status (id, status, reason, last_ok_at, attempted_at, updated_at) VALUES (?1, COALESCE(?2, 'unknown'), ?3, CASE WHEN ?2 = 'ok' THEN ?4 END, ?4, ?4)
         ON CONFLICT(id) DO UPDATE SET status = COALESCE(?2, status), reason = ?3, last_ok_at = CASE WHEN ?2 = 'ok' THEN ?4 ELSE last_ok_at END, attempted_at = ?4, updated_at = ?4`,
      ).bind(id, status, reason, at).run();
    },

    /** Published guides whose live checks are due (never checked, or last checked before `before`), oldest first. */
    async guidesDueForFreshness(before, limit) {
      const { results } = await db.prepare(
        `SELECT a.id AS app_id, a.slug, g.id AS guide_version_id, g.content_json,
                (SELECT MAX(f.checked_at) FROM freshness_checks f WHERE f.app_id = a.id) AS last_checked
           FROM apps a JOIN guide_versions g ON g.app_id = a.id AND g.status = 'published'
          WHERE a.deleted_at IS NULL
            AND COALESCE((SELECT MAX(f.checked_at) FROM freshness_checks f WHERE f.app_id = a.id), '') < ?
          ORDER BY last_checked IS NOT NULL, last_checked, a.slug
          LIMIT ?`,
      ).bind(before, limit).all();
      return results.map((r) => ({ appId: r.app_id, slug: r.slug, guideVersionId: r.guide_version_id, guide: JSON.parse(r.content_json), lastChecked: r.last_checked }));
    },

    async recordFreshness({ appId, guideVersionId, probesRun, probesChanged, outcome, result }) {
      await db.prepare(
        `INSERT INTO freshness_checks (id, app_id, guide_version_id, probes_run, probes_changed, outcome, result_json, checked_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      ).bind(newId("fc"), appId, guideVersionId, probesRun, probesChanged, outcome, result ? JSON.stringify(result).slice(0, 8000) : null, nowIso()).run();
    },

    /**
     * Opens a re-check item for a guide, or bumps the open one (one open item per guide and reason).
     * Returns the item's signal count.
     */
    async openRecheck({ appId, guideVersionId, reason, detail = null }) {
      const ts = nowIso();
      const row = await db.prepare(
        `INSERT INTO recheck_queue (id, app_id, guide_version_id, reason, status, signal_count, detail_json, opened_at, updated_at)
         VALUES (?,?,?,?, 'open', 1, ?,?,?)
         ON CONFLICT(app_id, reason) WHERE status = 'open'
           DO UPDATE SET signal_count = signal_count + 1, detail_json = COALESCE(excluded.detail_json, detail_json), updated_at = excluded.updated_at
         RETURNING signal_count`,
      ).bind(newId("rq"), appId, guideVersionId, reason, detail ? JSON.stringify(detail).slice(0, 4000) : null, ts, ts).first();
      return row.signal_count;
    },

    /** Closes open items for a guide (e.g. the live checks recovered). Returns how many were closed. */
    async resolveRecheck(appId, reason, resolution) {
      const ts = nowIso();
      const r = await db.prepare(
        "UPDATE recheck_queue SET status = 'resolved', resolution = ?, resolved_at = ?, updated_at = ? WHERE app_id = ? AND reason = ? AND status = 'open'",
      ).bind(resolution, ts, ts, appId, reason).run();
      return r.meta?.changes || 0;
    },

    /** Open re-check items, oldest first (operations view; no visitor data). */
    async openRechecks(limit = 100) {
      const { results } = await db.prepare(
        `SELECT a.slug, q.reason, q.signal_count, q.detail_json, q.opened_at, q.updated_at
           FROM recheck_queue q JOIN apps a ON a.id = q.app_id WHERE q.status = 'open' ORDER BY q.opened_at LIMIT ?`,
      ).bind(limit).all();
      return results.map((r) => ({ ...r, detail: r.detail_json ? JSON.parse(r.detail_json) : null, detail_json: undefined }));
    },

    /** Distinct visitors who said this guide version is wrong or outdated. */
    async negativeFeedbackVisitors(guideVersionId) {
      const row = await db.prepare(
        "SELECT COUNT(DISTINCT COALESCE(visitor_hash, id)) AS n FROM feedback WHERE guide_version_id = ? AND kind IN ('wrong', 'outdated')",
      ).bind(guideVersionId).first();
      return row?.n || 0;
    },

    async logRequest(r) {
      await db.prepare(
        `INSERT INTO request_log (id, trace_id, span_id, parent_span_id, method, route, path, status, duration_ms,
           client_class, country, colo, visitor_hash, error_code, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(newId("req"), r.trace_id, r.span_id, r.parent_span_id, r.method, r.route, r.path, r.status, r.duration_ms,
        r.client, r.country, r.colo, r.visitor_hash, r.error_code || null, nowIso()).run();
    },

    async addFeedback(guideVersionId, kind, claimKey, visitorHash) {
      await db.prepare("INSERT INTO feedback (id, guide_version_id, kind, claim_key, visitor_hash, created_at) VALUES (?,?,?,?,?,?)")
        .bind(newId("fb"), guideVersionId, kind, claimKey, visitorHash, nowIso()).run();
    },

    /** Retention: deletes expired counters and old request logs (called from the scheduled handler). */
    async purge(retentionDays) {
      const cutoff = new Date(Date.now() - retentionDays * 86400000).toISOString();
      await db.batch([
        db.prepare("DELETE FROM usage_counters WHERE expires_at < ?").bind(nowIso()),
        db.prepare("DELETE FROM request_log WHERE created_at < ?").bind(cutoff),
        db.prepare("DELETE FROM freshness_checks WHERE checked_at < ?").bind(new Date(Date.now() - 400 * 86400000).toISOString()),
        db.prepare("UPDATE generation_runs SET status = 'abandoned', finished_at = ? WHERE status = 'running' AND started_at < ?")
          .bind(nowIso(), new Date(Date.now() - 3600000).toISOString()),
      ]);
    },
  };
}
