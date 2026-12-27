// Runtime configuration. Every tunable lives here, read from Worker vars (wrangler.jsonc → "vars")
// or secrets, with safe defaults. Nothing else in the codebase reads `env.*` for settings directly,
// so the full list of knobs is in one place and documented in docs/engineering/SETUP.md → "Configuration".

const int = (v, d, min, max) => {
  const n = Number.parseInt(v ?? "", 10);
  if (!Number.isFinite(n)) return d;
  return Math.min(max, Math.max(min, n));
};
const bool = (v, d) => (v == null || v === "" ? d : /^(1|true|yes|on)$/i.test(String(v)));
/** An https URL, or the default when the value is missing or not https. */
const httpsUrl = (v, d) => { try { const u = new URL(String(v)); return u.protocol === "https:" ? u.toString() : d; } catch { return d; } };
const str = (v, d) => (v == null || String(v).trim() === "" ? d : String(v).trim());
const list = (v, d) => (v == null || String(v).trim() === "" ? d : String(v).split(",").map((s) => s.trim()).filter(Boolean));

export const DEFAULT_MODEL = "claude-opus-5-5";

export function loadConfig(env = {}) {
  return Object.freeze({
    appName: str(env.APP_NAME, "OAuth Atlas"),
    publicOrigin: str(env.PUBLIC_ORIGIN, ""),
    environment: str(env.ENVIRONMENT, "development"),

    // Agents
    models: Object.freeze({
      researcher: str(env.MODEL_RESEARCHER, DEFAULT_MODEL),
      writer: str(env.MODEL_WRITER, DEFAULT_MODEL),
      checker: str(env.MODEL_CHECKER, DEFAULT_MODEL),
    }),
    effort: Object.freeze({
      researcher: str(env.EFFORT_RESEARCHER, "medium"),
      writer: str(env.EFFORT_WRITER, "medium"),
      checker: str(env.EFFORT_CHECKER, "high"),
    }),
    useServerFallbacks: bool(env.USE_SERVER_FALLBACKS, true),
    maxOutputTokens: int(env.MAX_OUTPUT_TOKENS, 16000, 1024, 64000),
    researchMaxSearches: int(env.RESEARCH_MAX_SEARCHES, 6, 1, 20),
    researchMaxFetches: int(env.RESEARCH_MAX_FETCHES, 8, 1, 20),
    maxPauseContinuations: int(env.MAX_PAUSE_CONTINUATIONS, 3, 0, 10),
    checkerMaxRevisions: int(env.CHECKER_MAX_REVISIONS, 1, 0, 3),
    llmTimeoutMs: int(env.LLM_TIMEOUT_MS, 240000, 10000, 600000),
    // Per-run cost ceiling (ROADMAP N3): input + output tokens across every agent call in one run. The
    // run stops before the next model call once it is reached, and the visitor's run is refunded.
    runTokenBudget: int(env.RUN_TOKEN_BUDGET, 500000, 20000, 5000000),

    // Prober (deterministic, non-LLM checks)
    probeTimeoutMs: int(env.PROBE_TIMEOUT_MS, 6000, 1000, 20000),
    probeMaxBytes: int(env.PROBE_MAX_BYTES, 262144, 4096, 2097152),
    probeMaxTargets: int(env.PROBE_MAX_TARGETS, 12, 1, 40),
    probeUserAgent: str(env.PROBE_USER_AGENT, "OAuthAtlasProbe/1.0 (+docs/SECURITY.md)"),

    // Freshness job (ROADMAP N1): the daily cron re-runs the stored live checks of guides not checked
    // for FRESHNESS_INTERVAL_DAYS, a few guides per run (no model calls, no cost beyond Worker requests).
    freshnessEnabled: bool(env.FRESHNESS_ENABLED, true),
    freshnessIntervalDays: int(env.FRESHNESS_INTERVAL_DAYS, 7, 1, 90),
    freshnessGuidesPerRun: int(env.FRESHNESS_GUIDES_PER_RUN, 3, 1, 25),
    freshnessProbesPerGuide: int(env.FRESHNESS_PROBES_PER_GUIDE, 8, 1, 20),
    // Feedback → re-check queue (ROADMAP N2): distinct visitors saying "wrong"/"outdated" before a guide is queued.
    feedbackRecheckThreshold: int(env.FEEDBACK_RECHECK_THRESHOLD, 1, 1, 100),

    // Input, abuse and cost limits (fail closed)
    maxQueryLength: int(env.MAX_QUERY_LENGTH, 120, 10, 500),
    runsPerVisitorPerDay: int(env.RUNS_PER_VISITOR_PER_DAY, 5, 0, 1000),
    runsPerDayGlobal: int(env.RUNS_PER_DAY_GLOBAL, 40, 0, 100000),
    apiRequestsPerVisitorPerMinute: int(env.API_REQUESTS_PER_VISITOR_PER_MINUTE, 60, 1, 10000),
    generationEnabled: bool(env.GENERATION_ENABLED, true),
    requireTurnstile: bool(env.REQUIRE_TURNSTILE, false),
    turnstileSiteKey: str(env.TURNSTILE_SITE_KEY, ""),

    // Model key check (OA-13): a free token-counting call that tells whether the key works. While it
    // doesn't, or nobody knows, generation is shown as unavailable. Off = trust any key that exists.
    keyCheckEnabled: bool(env.KEY_CHECK_ENABLED, true),
    keyCheckIntervalHours: int(env.KEY_CHECK_INTERVAL_HOURS, 24, 1, 168),
    keyCheckRetryMinutes: int(env.KEY_CHECK_RETRY_MINUTES, 60, 10, 1440),
    keyCheckGraceHours: int(env.KEY_CHECK_GRACE_HOURS, 48, 2, 336),
    keyCheckTimeoutMs: int(env.KEY_CHECK_TIMEOUT_MS, 10000, 1000, 30000),

    // Storage / observability
    requestLogEnabled: bool(env.REQUEST_LOG_ENABLED, true),
    requestLogRetentionDays: int(env.REQUEST_LOG_RETENTION_DAYS, 30, 1, 400),
    guideCacheDays: int(env.GUIDE_CACHE_DAYS, 30, 0, 365),
    libraryPageSize: int(env.LIBRARY_PAGE_SIZE, 100, 10, 500),
    corsOrigins: list(env.CORS_ORIGINS, []),
    providerLogos: bool(env.PROVIDER_LOGOS, true),
    webAnalytics: bool(env.WEB_ANALYTICS, false),
    releaseNotesUrl: httpsUrl(env.RELEASE_NOTES_URL, "https://github.com/jayant4202/oauth-atlas/blob/oauth-atlas-main/docs/engineering/VERSION-HISTORY.md"),
    clientErrorReporting: bool(env.CLIENT_ERROR_REPORTING, true),
    clientTimeoutMs: int(env.CLIENT_TIMEOUT_MS, 15000, 3000, 60000),

    // Secret presence (values themselves are never copied into config)
    hasAnthropicKey: Boolean(env.ANTHROPIC_API_KEY),
    hasTurnstileSecret: Boolean(env.TURNSTILE_SECRET),
    hasVisitorKey: Boolean(env.VISITOR_HASH_KEY),
  });
}

/** The subset that is safe to show to browsers (GET /api/config). `keyWorks`: see agents/keycheck.js. */
export function publicConfig(cfg, keyWorks = cfg.hasAnthropicKey) {
  return {
    appName: cfg.appName,
    generation: {
      enabled: cfg.generationEnabled && keyWorks,
      reason: !cfg.generationEnabled ? "disabled_by_operator" : !keyWorks ? "not_configured" : null,
      perVisitorPerDay: cfg.runsPerVisitorPerDay,
      turnstileSiteKey: cfg.requireTurnstile ? cfg.turnstileSiteKey : "",
    },
    maxQueryLength: cfg.maxQueryLength,
    models: cfg.models,
    client: { errorReporting: cfg.clientErrorReporting, timeoutMs: cfg.clientTimeoutMs },
    links: { releaseNotes: cfg.releaseNotesUrl },
  };
}
