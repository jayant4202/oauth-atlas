// Is the model key usable? (OA-13) A key that exists isn't necessarily valid, and offering a run that
// is bound to fail wastes a visitor's time.
//
// The check asks Anthropic to count the tokens of one word with each configured model. Token counting
// is documented as free to use and has its own rate limit; no text is generated. A bad key gets 401 and
// a key without permission 403. It can't tell whether the account has credit left.
//
//   when    the daily cron; in the background when a visitor loads the site and the last answer is old;
//           and a real run that fails with `llm_auth` records the failure at once
//   stores  the result, a reason code and times in `service_status`; never the key
//   fails   closed: no successful check, or none within KEY_CHECK_GRACE_HOURS, means unavailable.
//           An outage at Anthropic is not a verdict on the key, so the last good answer stands until then.

import { classifyLlmError, makeClient } from "./llm.js";
import { log } from "../lib/trace.js";

const HOUR = 3600000;
// Codes that say something about our key or configuration, as opposed to the service having a bad day.
const CONCLUSIVE = new Set(["llm_auth", "llm_bad_request", "not_configured"]);

/** Whether a stored result allows new runs to be offered. */
export function keyUsable(cfg, row, now = Date.now()) {
  if (!cfg.hasAnthropicKey) return false;
  if (!cfg.keyCheckEnabled) return true;
  return row?.status === "ok" && now - Date.parse(row.last_ok_at) < cfg.keyCheckGraceHours * HOUR;
}

/** Reads the stored result. A storage problem counts as "not usable" and never breaks the page. */
export async function readKeyStatus(repo) {
  return repo.serviceStatus("model_key").catch((e) => { log("warn", "key_status_unreadable", { message: e?.message }); return null; });
}

/** Whether it's time to look again: daily while things are fine, sooner while they aren't. */
export function keyCheckDue(cfg, row, now = Date.now()) {
  if (!cfg.generationEnabled || !cfg.hasAnthropicKey || !cfg.keyCheckEnabled) return false;
  if (!row) return true;
  const fine = row.status === "ok" && !row.reason;
  return now - Date.parse(row.attempted_at) >= (fine ? cfg.keyCheckIntervalHours * HOUR : cfg.keyCheckRetryMinutes * 60000);
}

/**
 * Runs the check and stores the outcome. The attempt is claimed first with one conditional write, so
 * any number of visitors arriving together cause a single check.
 */
export async function checkKey(env, cfg, repo, { client, now = () => Date.now() } = {}) {
  const row = await repo.serviceStatus("model_key");
  if (!keyCheckDue(cfg, row, now())) return { checked: false };
  if (!(await repo.claimServiceCheck("model_key", row?.attempted_at ?? null, new Date(now()).toISOString()))) return { checked: false };
  try {
    const api = client || makeClient(env, cfg);
    for (const model of new Set(Object.values(cfg.models))) {
      await api.messages.countTokens({ model, messages: [{ role: "user", content: "ping" }] }, { timeout: cfg.keyCheckTimeoutMs, maxRetries: 0 });
    }
    await repo.recordServiceStatus("model_key", { status: "ok", at: new Date(now()).toISOString() });
    log("info", "key_check", { status: "ok" });
    return { checked: true, status: "ok" };
  } catch (e) {
    const { code } = classifyLlmError(e);
    const status = CONCLUSIVE.has(code) ? "failed" : null; // null: keep the last verdict, note the reason
    await repo.recordServiceStatus("model_key", { status, reason: code, at: new Date(now()).toISOString() });
    log(status ? "error" : "warn", "key_check", { status: status || "inconclusive", code });
    return { checked: true, status: status || "inconclusive", code };
  }
}
