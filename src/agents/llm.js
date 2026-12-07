// Thin wrapper around the official Anthropic SDK shared by the three LLM agents.
// - Server tools (web_search / web_fetch) run on Anthropic's side; we resume `pause_turn`.
// - Structured outputs (output_config.format) guarantee the Writer/Checker JSON shape.
// - Server-side refusal fallbacks are on by default (USE_SERVER_FALLBACKS) and reported.
// - Token usage is accumulated per run for cost tracking (generation_runs.tokens_*).

import Anthropic from "@anthropic-ai/sdk";

export class AgentError extends Error {
  constructor(code, message) { super(message); this.name = "AgentError"; this.code = code; }
}

export function makeClient(env, cfg) {
  if (!env.ANTHROPIC_API_KEY) throw new AgentError("not_configured", "ANTHROPIC_API_KEY is not set");
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: cfg.llmTimeoutMs, maxRetries: 2 });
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
    const params = { ...base, messages };
    // Long outputs: stream and collect the final message (avoids HTTP timeouts on big turns).
    const stream = cfg.useServerFallbacks ? client.beta.messages.stream(params) : client.messages.stream(params);
    response = await stream.finalMessage();
    usage.calls++;
    addUsage(usage, response.usage);
    if (response.stop_reason !== "pause_turn") break;
    messages = [{ role: "user", content: user }, { role: "assistant", content: response.content }];
  }
  if (response.stop_reason === "refusal") throw new AgentError("refusal", "The model declined this request.");
  if (response.stop_reason === "pause_turn") throw new AgentError("incomplete", "Research did not finish within the continuation limit.");
  if (response.stop_reason === "max_tokens") throw new AgentError("truncated", "The agent's answer was cut off (max_tokens).");

  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  let parsed = null;
  if (schema) {
    try { parsed = JSON.parse(text); } catch { throw new AgentError("bad_output", "Agent returned invalid JSON."); }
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
