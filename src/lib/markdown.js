// Renders a guide as Markdown, for sharing in a PR, wiki, ticket or with an agent.

const BADGE = { tested: "✅ tested", sourced: "📄 sourced", uncertain: "⚠️ uncertain" };
const OWNER = { agent: "🤖 agent", you: "🧑 you", provider: "🏢 provider" };
const esc = (s) => String(s ?? "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|");

export function range(min, max, unit) {
  if (min === 0 && max === 0) return `none`;
  const f = (n) => (Number.isInteger(n) ? n : n.toFixed(1));
  return min === max ? `${f(min)} ${unit}` : `${f(min)}–${f(max)} ${unit}`;
}

export function toMarkdown(g, { url = "" } = {}) {
  const claims = new Map((g.claims || []).map((c) => [c.id, c]));
  const sources = new Map((g.sources || []).map((s) => [s.id, s]));
  const refs = (ids) => {
    const list = (ids || []).map((id) => claims.get(id)).filter(Boolean);
    if (!list.length) return "";
    const worst = list.some((c) => c.status === "uncertain") ? "uncertain" : list.every((c) => c.status === "tested") ? "tested" : "sourced";
    return ` _(${BADGE[worst]}: ${list.map((c) => c.id).join(", ")})_`;
  };
  const L = [];
  L.push(`# ${g.app.name}: OAuth app setup and approval`, "");
  if (url) L.push(`Live guide: ${url}`, "");
  L.push(`> ${esc(g.summary)}`, "");
  L.push("| | |", "|---|---|");
  L.push(`| Difficulty | **${g.difficulty.level.replace("_", " ")}** (${g.difficulty.score}/5) — ${esc(g.difficulty.rationale)} |`);
  L.push(`| Your hands-on time | ${range(g.time.hands_on.min_hours, g.time.hands_on.max_hours, "hours")} — ${esc(g.time.hands_on.note)} |`);
  L.push(`| Waiting on the provider | ${range(g.time.approval_wait.min_days, g.time.approval_wait.max_days, "days")} — ${esc(g.time.approval_wait.note)} |`);
  L.push(`| Total to production | ${esc(g.time.total_to_production)} |`);
  L.push(`| Approval gate | \`${g.gate.type}\` — ${esc(g.gate.description)} |`);
  L.push(`| Skip it for now? | Managed/shared app: ${g.managed_option.available} — ${esc(g.managed_option.note)} |`);
  L.push(`| Last verified | ${g.meta?.last_verified || "unknown"} (${g.meta?.origin || "unknown"}) |`, "");

  for (const p of g.phases || []) {
    L.push(`## ${p.name}`, "", `_${esc(p.goal)}_`, "");
    for (const s of p.steps || []) {
      L.push(`- [ ] **${esc(s.title)}** — ${OWNER[s.owner] || s.owner}, ${esc(s.effort)}${refs(s.claim_ids)}`);
      L.push(`  ${esc(s.detail)}${s.url ? ` [link](${s.url})` : ""}`);
    }
    L.push("");
  }
  if (g.requirements?.length) {
    L.push("## Requirements", "", "| Requirement | Needed for | Detail |", "|---|---|---|");
    for (const r of g.requirements) L.push(`| ${esc(r.item)} | ${r.required_for} | ${esc(r.detail)}${refs(r.claim_ids)} |`);
    L.push("");
  }
  if (g.scopes?.tiers?.length) {
    L.push("## Scopes", "", esc(g.scopes.notes), "");
    for (const t of g.scopes.tiers) L.push(`- **${esc(t.tier)}** (${t.examples.map((e) => `\`${esc(e)}\``).join(", ")}): ${esc(t.review_impact)}`);
    L.push("");
  }
  if (g.nuances?.length) {
    L.push("## Nuances", "");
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
  for (const d of g.agent_assist?.drafts || []) L.push(`### Draft: ${esc(d.title)}`, "", "```text", d.content, "```", "");

  L.push("## Evidence", "", "| Claim | Status | Sources | Note |", "|---|---|---|---|");
  for (const c of g.claims || []) {
    const src = (c.source_ids || []).map((id) => sources.get(id)).filter(Boolean).map((s) => `[${s.id}](${s.url})`).join(" ");
    L.push(`| ${c.id}: ${esc(c.text)} | ${BADGE[c.status]} | ${src} | ${esc(c.note)} |`);
  }
  L.push("");
  if (g.probes?.length) {
    L.push("### Live checks run by the Prober agent", "");
    for (const p of g.probes) L.push(`- \`${p.check}\` ${p.target} → **${p.outcome}**: ${esc(p.result)} (${p.at})`);
    L.push("");
  }
  L.push("### Sources", "");
  for (const s of g.sources || []) L.push(`- ${s.id} — [${esc(s.title)}](${s.url}) (${s.kind}${s.retrieved_at ? `, retrieved ${s.retrieved_at}` : ""})`);
  if (g.review?.open_issues?.length) {
    L.push("", "### Open issues from the Checker agent", "");
    for (const i of g.review.open_issues) L.push(`- (${i.severity}) ${esc(i.problem)}`);
  }
  if (g.open_questions?.length) {
    L.push("", "### Could not verify", "", ...g.open_questions.map((q) => `- ${esc(q)}`));
  }
  L.push("", "_Status key: ✅ tested = shown by a live check an agent ran; 📄 sourced = stated in a cited page; ⚠️ uncertain = inferred, community-only or conflicting._");
  return L.join("\n") + "\n";
}
