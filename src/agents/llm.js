// Thin wrapper around the official Anthropic SDK shared by the three LLM agents.
// - Server tools (web_search / web_fetch) run on Anthropic's side; we resume `pause_turn`.
// - Structured outputs (output_config.format) guarantee the Writer/Checker JSON shape.
// - Server-side refusal fallbacks are on by default (USE_SERVER_FALLBACKS) and reported.
// - Token usage is accumulated per run for cost tracking (generation_runs.tokens_*).

import Anthropic from "@anthropic-ai/sdk";

export class AgentError extends Error {
  /**
   * @param {string} code      stable machine code, stored in generation_runs.error_code
   * @param {string} message   safe to show to visitors (never contains provider error bodies)
   * @param {object} [opts]    retryable: worth trying again later; ourFault: the visitor's quota is refunded
   */
  constructor(code, message, { retryable = false, ourFault = false, cause } = {}) {
    super(message);
    this.name = "AgentError";
    this.code = code;
    this.retryable = retryable;
    this.ourFault = ourFault;
    if (cause) this.cause = cause;
  }
}

/**
 * Maps any failure from the Anthropic SDK (or the network under it) to an AgentError with a
 * visitor-safe message. Provider error bodies are kept only in `cause` for logs.
 */
export function classifyLlmError(e) {
  if (e instanceof AgentError) return e;
  const status = typeof e?.status === "number" ? e.status : null;
  const name = e?.constructor?.name || e?.name || "";
  if (/Timeout/i.test(name)) return new AgentError("llm_timeout", "The AI model took too long to answer. Please try again in a minute.", { retryable: true, ourFault: true, cause: e });
  if (/Connection/i.test(name) || (!status && /fetch|network|socket|ECONN/i.test(e?.message || ""))) {
    return new AgentError("llm_unreachable", "We couldn't reach the AI model. Please try again in a minute.", { retryable: true, ourFault: true, cause: e });
  }
  if (status === 401 || status === 403) return new AgentError("llm_auth", "This deployment's AI key is missing or invalid, so new guides can't be generated right now. The library still works.", { ourFault: true, cause: e });
  if (status === 429) return new AgentError("llm_rate_limited", "The AI model is rate-limited right now. Please try again in a few minutes.", { retryable: true, ourFault: true, cause: e });
  if (status === 529 || status === 503 || status === 502 || status === 500) return new AgentError("llm_overloaded", "The AI model is overloaded right now. Please try again in a few minutes.", { retryable: true, ourFault: true, cause: e });
  if (status === 400 || status === 404 || status === 413 || status === 422) return new AgentError("llm_bad_request", "The AI request was rejected (configuration problem). The site owner can see details in the logs.", { ourFault: true, cause: e });
  return new AgentError("internal", "The agents hit an unexpected error.", { retryable: true, ourFault: true, cause: e });
}

export function makeClient(env, cfg) {
  if (!env.ANTHROPIC_API_KEY) throw new AgentError("not_configured", "Live generation isn’t configured on this deployment yet.", { ourFault: true });
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: cfg.llmTimeoutMs, maxRetries: 2 });
}

/** Tokens a run has used so far (input incl. cache reads/writes, plus output). */
export const usedTokens = (u) => (u?.input_tokens || 0) + (u?.output_tokens || 0);

/** Stops a run that has reached its token budget (ROADMAP N3). The visitor is refunded (ourFault). */
export function assertBudget(cfg, usage) {
  if (!cfg.runTokenBudget || usedTokens(usage) < cfg.runTokenBudget) return;
  throw new AgentError("budget_exceeded", "This run reached its cost limit before it finished, so we stopped it. It didn’t count toward your daily limit; try again later or try the provider’s website address.", { ourFault: true });
}

export function newUsage() {
  return { input_tokens: 0, output_tokens: 0, web_search_requests: 0, web_fetch_requests: 0, calls: 0, fallbacks: 0 };
}

function addUsage(acc, u) {
  if (!u) return;
  acc.input_tokens += (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  acc.output_tokens += u.output_tokens || 0;
  acc.web_search_requests += u.server_tool_use?.web_search_requests || 0;
  acc.web_fetch_requests += u.server_tool_use?.web_fetch_requests || 0;
  if ((u.iterations || []).some((it) => it.type === "fallback_message")) acc.fallbacks++;
}

/**
 * Runs one agent turn to completion. Returns { text, json, content, stopReason }.
 * `schema` → structured JSON output; `tools` → server tools. Resumes pause_turn up to the limit.
 */
export async function runAgent(client, cfg, usage, { model, effort, system, user, tools, schema, maxTokens }) {
  assertBudget(cfg, usage);
  const base = {
    model,
    max_tokens: maxTokens || cfg.maxOutputTokens,
    system,
    thinking: { type: "adaptive" },
    output_config: { effort, ...(schema ? { format: { type: "json_schema", schema } } : {}) },
    ...(tools?.length ? { tools } : {}),
  };
  if (cfg.useServerFallbacks) {
    base.betas = ["server-side-fallback-2026-07-01"];
    base.fallbacks = "default";
  }
  let messages = [{ role: "user", content: user }];
  let response;
  for (let i = 0; i <= cfg.maxPauseContinuations; i++) {
    if (i) assertBudget(cfg, usage); // between pause_turn continuations too
    // Never ask for more output than the budget has left (floor 1024 so a call can still finish).
    const left = cfg.runTokenBudget ? cfg.runTokenBudget - usedTokens(usage) : Infinity;
    const params = { ...base, max_tokens: Math.max(1024, Math.min(base.max_tokens, left)), messages };
    // Long outputs: stream and collect the final message (avoids HTTP timeouts on big turns).
    try {
      const stream = cfg.useServerFallbacks ? client.beta.messages.stream(params) : client.messages.stream(params);
      response = await stream.finalMessage();
    } catch (e) {
      throw classifyLlmError(e);
    }
    usage.calls++;
    addUsage(usage, response.usage);
    if (response.stop_reason !== "pause_turn") break;
    messages = [{ role: "user", content: user }, { role: "assistant", content: response.content }];
  }
  if (response.stop_reason === "refusal") throw new AgentError("refusal", "The model declined this request.");
  if (response.stop_reason === "pause_turn") throw new AgentError("incomplete", "Research didn’t finish within its step budget. Try again, or try the provider’s website address.", { retryable: true, ourFault: true });
  if (response.stop_reason === "max_tokens") throw new AgentError("truncated", "An agent’s answer was cut off before it finished. Please try again.", { retryable: true, ourFault: true });

  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  let parsed = null;
  if (schema) {
    try { parsed = JSON.parse(text); } catch { throw new AgentError("bad_output", "An agent returned output we couldn’t read. Please try again.", { retryable: true, ourFault: true }); }
  }
  return { text, json: parsed, content: response.content, stopReason: response.stop_reason };
}

/** URLs the model actually retrieved via web_search / web_fetch (ground truth for citations). */
export function retrievedUrls(content) {
  const urls = new Set();
  for (const b of content || []) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      for (const r of b.content) if (r?.url) urls.add(r.url);
    }
    if (b.type === "web_fetch_tool_result" && b.content?.url) urls.add(b.content.url);
  }
  return [...urls];
}
