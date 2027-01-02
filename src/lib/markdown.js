// Renders a guide as Markdown, for sharing in a PR, wiki, ticket or with an agent.
//
// Everything in a guide can come from an AI agent, so every value is escaped for the context it lands
// in (CodeQL js/incomplete-sanitization, fixed in v1.4.0):
//   text()  inline text and table cells: backslash first, then | [ ] < > ` * _ (all occurrences)
//   code()  inline code: a backtick fence longer than any backtick run inside the value
//   fence() a fenced block whose fence is longer than any backtick run inside the content
//   link()  only https URLs, in <…> form with characters that could end the link percent-encoded

const BADGE = { tested: "✅ tested", sourced: "📄 sourced", uncertain: "⚠️ uncertain" };
const OWNER = { agent: "🤖 agent", you: "🧑 you", provider: "🏢 provider" };

/** Escapes text for inline Markdown and table cells. Backslash is escaped first, so no escape can be undone. */
export const esc = (s) => String(s ?? "")
  .replace(/\r\n?|\n/g, " ")
  .replace(/\\/g, "\\\\")
  .replace(/[|[\]`*_]/g, (c) => `\\${c}`)
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;");

/** Longest run of character `ch` in `s`. A plain loop: no dynamic regex, no argument-count limit on huge text. */
const longestRun = (s, ch) => {
  let best = 0, run = 0;
  for (const c of String(s)) { run = c === ch ? run + 1 : 0; if (run > best) best = run; }
  return best;
};
/** Inline code that can't be broken out of, whatever backticks the value contains. */
export function code(s) {
  const v = String(s ?? "").replace(/\r\n?|\n/g, " ");
  const tick = "`".repeat(longestRun(v, "`") + 1);
  const pad = /^`|`$/.test(v) || /^ .* $/.test(v) ? " " : "";
  return `${tick}${pad}${v}${pad}${tick}`;
}
/** A fenced block whose fence is always longer than any backtick run in the content. */
export function fence(content, info = "text") {
  const f = "`".repeat(Math.max(3, longestRun(content, "`") + 1));
  return [`${f}${info}`, String(content ?? ""), f];
}
/** https URL as a Markdown link destination, or null. */
export function mdUrl(u) {
  try {
    const x = new URL(String(u));
    if (x.protocol !== "https:") return null;
    return `<${x.href.replace(/[<>()\s\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)}>`;
  } catch { return null; }
}
const link = (label, url) => { const d = mdUrl(url); return d ? `[${esc(label)}](${d})` : esc(label); };

// The same words as the page (public/app.js), so a pasted guide never shows the data's own codes.
const LEVEL = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
const GATE = { self_serve: "No provider review", optional_review: "Review not always needed", required_review: "Provider review", security_assessment: "Review and security assessment", partner_approval: "Partner approval" };
const START = { yes: "Yes", no: "No", unknown: "Not known" };
const FOR = { development: "Developing", production: "Production", listing: "Being listed" };
const words = (map, v) => map[v] || String(v ?? "").replace(/_/g, " ");
const count = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"}`;
const hours = (x) => (x < 1 ? `${Math.round(x * 60)} min` : count(Number(x.toFixed(1)), "hour"));
const days = (d) => count(d, "day");
/** "None", "Up to 10 days", "15 min to 2 hours" or a single value. */
export function range(min, max, unit) {
  if (!max) return "None";
  if (!min) return `Up to ${unit(max)}`;
  return min === max ? unit(max) : `${unit(min)} to ${unit(max)}`;
}

export function toMarkdown(g, { url = "", version = null, old = false } = {}) {
  const claims = new Map((g.claims || []).map((c) => [c.id, c]));
  const sources = new Map((g.sources || []).map((s) => [s.id, s]));
  const refs = (ids) => {
    const list = (ids || []).map((id) => claims.get(id)).filter(Boolean);
    if (!list.length) return "";
    const worst = list.some((c) => c.status === "uncertain") ? "uncertain" : list.every((c) => c.status === "tested") ? "tested" : "sourced";
    return ` _(${BADGE[worst]}: ${list.map((c) => esc(c.id)).join(", ")})_`;
  };
  const L = [];
  L.push(`# ${esc(g.app.name)}: OAuth app setup and approval`, "");
  if (mdUrl(url)) L.push(`Live guide: ${mdUrl(url)}`, "");
  if (version != null) L.push(`Version ${version}${old ? ", which is not the current one" : ""}.`, "");
  L.push(`> ${esc(g.summary)}`, "");
  L.push("| | |", "|---|---|");
  L.push(`| Difficulty | **${esc(words(LEVEL, g.difficulty.level))}** — ${esc(g.difficulty.rationale)} |`);
  L.push(`| Your hands-on time | ${range(g.time.hands_on.min_hours, g.time.hands_on.max_hours, hours)} — ${esc(g.time.hands_on.note)} |`);
  L.push(`| Waiting on the provider | ${range(g.time.approval_wait.min_days, g.time.approval_wait.max_days, days)} — ${esc(g.time.approval_wait.note)} |`);
  L.push(`| Total to production | ${esc(g.time.total_to_production)} |`);
  L.push(`| What blocks you | ${esc(words(GATE, g.gate.type))} — ${esc(g.gate.description)}${g.gate.needed_when ? ` Needed when: ${esc(g.gate.needed_when)}` : ""} |`);
  L.push(`| Start without your own OAuth app | ${esc(words(START, g.managed_option.available))} — ${esc(g.managed_option.note)} |`);
  L.push(`| Last verified | ${esc(g.meta?.last_verified || "unknown")} (${esc(g.meta?.origin || "unknown")}) |`, "");

  for (const p of g.phases || []) {
    L.push(`## ${esc(p.name)}`, "", `_${esc(p.goal)}_`, "");
    for (const s of p.steps || []) {
      L.push(`- [ ] **${esc(s.title)}** — ${OWNER[s.owner] || esc(s.owner)}, ${esc(s.effort)}${refs(s.claim_ids)}`);
      L.push(`  ${esc(s.detail)}${mdUrl(s.url) ? ` ${link("link", s.url)}` : ""}`);
    }
    L.push("");
  }
  if (g.requirements?.length) {
    L.push("## Requirements", "", "| Requirement | Needed for | Detail |", "|---|---|---|");
    for (const r of g.requirements) L.push(`| ${esc(r.item)} | ${esc(words(FOR, r.required_for))} | ${esc(r.detail)}${refs(r.claim_ids)} |`);
    L.push("");
  }
  if (g.scopes?.tiers?.length) {
    L.push("## Scopes", "", esc(g.scopes.notes), "");
    for (const t of g.scopes.tiers) L.push(`- **${esc(t.tier)}** (${(t.examples || []).map(code).join(", ")}): ${esc(t.review_impact)}`);
    L.push("");
  }
  if (g.nuances?.length) {
    L.push("## Know before you plan", "");
    for (const n of g.nuances) L.push(`- **${esc(n.title)}** — ${esc(n.detail)}${refs(n.claim_ids)}`);
    L.push("");
  }
  if (g.blockers?.length) {
    L.push("## If you get stuck", "", "| Symptom | Cause | Fix |", "|---|---|---|");
    for (const b of g.blockers) L.push(`| ${esc(b.symptom)} | ${esc(b.cause)} | ${esc(b.fix)}${refs(b.claim_ids)} |`);
    L.push("");
  }
  L.push("## What an agent can do vs. what you must do", "");
  L.push("**An agent can:**", ...(g.agent_assist?.can_do || []).map((x) => `- ${esc(x)}`), "");
  L.push("**You must:**", ...(g.agent_assist?.you_must || []).map((x) => `- ${esc(x)}`), "");
  for (const d of g.agent_assist?.drafts || []) L.push(`### Draft: ${esc(d.title)}`, "", ...fence(d.content), "");

  L.push("## Evidence", "", "| Claim | Status | Sources | Note |", "|---|---|---|---|");
  for (const c of g.claims || []) {
    const src = (c.source_ids || []).map((id) => sources.get(id)).filter(Boolean).map((s) => link(s.id, s.url)).join(" ");
    L.push(`| ${esc(c.id)}: ${esc(c.text)} | ${BADGE[c.status] || esc(c.status)} | ${src} | ${esc(c.note)} |`);
  }
  L.push("");
  if (g.probes?.length) {
    L.push("### Live checks run by the Prober agent", "");
    for (const p of g.probes) L.push(`- ${code(p.check)} ${code(p.target)} → **${esc(p.outcome)}**: ${esc(p.result)} (${esc(p.at)})`);
    L.push("");
  }
  L.push("### Sources", "");
  for (const s of g.sources || []) L.push(`- ${esc(s.id)} — ${link(s.title || s.url, s.url)} (${esc(String(s.kind).replace(/_/g, " "))}${s.retrieved_at ? `, retrieved ${esc(s.retrieved_at)}` : ""})`);
  if (g.review?.open_issues?.length) {
    L.push("", "### Open issues from the Checker agent", "");
    for (const i of g.review.open_issues) L.push(`- (${esc(i.severity)}) ${esc(i.problem)}`);
  }
  if (g.open_questions?.length) {
    L.push("", "### Could not verify", "", ...g.open_questions.map((q) => `- ${esc(q)}`));
  }
  L.push("", "_Status key: ✅ tested = shown by a live check an agent ran; 📄 sourced = stated in a cited page; ⚠️ uncertain = inferred, community-only or conflicting._");
  return L.join("\n") + "\n";
}
