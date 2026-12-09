// Freshness job (ROADMAP N1). Runs from the daily cron; no LLM, no model cost.
//
//   1 pick   published guides not checked for FRESHNESS_INTERVAL_DAYS, oldest first, a few per run
//   2 probe  re-run each guide's stored live checks with the Prober (same checks, same targets)
//   3 judge  a check that moved between pass and fail is a change; inconclusive moves are ignored
//   4 act    change → open a "probe_changed" re-check item (the guide shows "needs re-check");
//            no change → close any open probe_changed item (the provider recovered)
//   5 record every run is stored in freshness_checks, so the history is queryable
//
// The orchestrator in the request path never calls this; the scheduled handler does. A guide that
// fails to check is recorded as `error` and retried on the next interval, never flagged.

import { reprobe } from "./prober.js";
import { log } from "../lib/trace.js";

export async function runFreshness(repo, cfg, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  const before = new Date(now() - cfg.freshnessIntervalDays * 86400000).toISOString();
  const due = await repo.guidesDueForFreshness(before, cfg.freshnessGuidesPerRun);
  const summary = { checked: 0, changed: 0, recovered: 0, errors: 0, slugs: [] };
  for (const g of due) {
    summary.slugs.push(g.slug);
    try {
      const { results, changed } = await reprobe(g.guide.probes || [], cfg, {
        fetchImpl, limit: cfg.freshnessProbesPerGuide, oidcEndpoint: g.guide.oauth_metadata?.authorization_endpoint || null,
      });
      await repo.recordFreshness({
        appId: g.appId, guideVersionId: g.guideVersionId, probesRun: results.length, probesChanged: changed.length,
        outcome: changed.length ? "changed" : "unchanged", result: { results },
      });
      summary.checked++;
      if (changed.length) {
        summary.changed++;
        await repo.openRecheck({
          appId: g.appId, guideVersionId: g.guideVersionId, reason: "probe_changed",
          detail: { changed: changed.map((c) => ({ check: c.check, target: c.target, before: c.before, after: c.after })) },
        });
        log("warn", "freshness_changed", { slug: g.slug, changed: changed.length, checks: changed.map((c) => `${c.check}:${c.before}->${c.after}`) });
      } else if (results.length && (await repo.resolveRecheck(g.appId, "probe_changed", "checks_recovered"))) {
        summary.recovered++;
      }
    } catch (e) {
      summary.errors++;
      log("error", "freshness_guide_failed", { slug: g.slug, message: e?.message });
      await repo.recordFreshness({ appId: g.appId, guideVersionId: g.guideVersionId, probesRun: 0, probesChanged: 0, outcome: "error", result: { error: String(e?.message || e).slice(0, 200) } }).catch(() => {});
    }
  }
  return summary;
}
