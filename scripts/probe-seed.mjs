// Runs the Prober agent (src/agents/prober.js, the same code the live pipeline uses) against every
// curated guide, then records the results IN the guide:
//   * guide.probes / guide.oauth_metadata  ← raw live-check results
//   * claims with a `test` hint become "tested" (with a probe source) only if that probe passed;
//     otherwise they keep their status and the note says what the check saw.
//   * cited official links that fail are reported (and listed in docs/engineering/VERIFICATION.md).
// Usage: node scripts/probe-seed.mjs [slug ...]
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { runProbes } from "../src/agents/prober.js";
import { loadConfig } from "../src/config.js";

const cfg = loadConfig({ PROBE_MAX_TARGETS: "20", PROBE_TIMEOUT_MS: "10000" });
const dir = fileURLToPath(new URL("../seed/guides/", import.meta.url));
const only = process.argv.slice(2);
const today = new Date().toISOString().slice(0, 10);
const report = [];

for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  const path = dir + file;
  const g = JSON.parse(readFileSync(path, "utf8"));
  if (only.length && !only.includes(g.app.slug)) continue;
  const t = g._probe || {};
  // reset previous probe evidence (idempotent)
  g.sources = g.sources.filter((s) => s.kind !== "probe");
  const probeIds = new Set();
  for (const c of g.claims) {
    c.source_ids = c.source_ids.filter((id) => !/^p\d+$/.test(id));
    if (c.test && c.status === "tested") c.status = c.source_ids.length ? "sourced" : "uncertain";
  }
  const links = [...(t.links || []), ...g.sources.filter((s) => s.kind === "official").map((s) => ({ url: s.url, label: s.id }))];
  const { probes, metadata } = await runProbes({ authHosts: t.authHosts, authorizeUrls: t.authorizeUrls, links }, cfg);
  g.probes = probes.map((p, i) => ({ id: `p${i + 1}`, ...p }));
  g.oauth_metadata = metadata;
  for (const c of g.claims.filter((x) => x.test)) {
    const p = g.probes.find((x) => x.check === c.test.check && x.target === c.test.target);
    if (p && p.outcome === "pass") {
      if (!probeIds.has(p.id)) g.sources.push({ id: p.id, url: p.target, title: `Live check (${p.check}) by the Prober agent`, kind: "probe", retrieved_at: today });
      probeIds.add(p.id);
      c.source_ids.push(p.id);
      c.status = "tested";
      c.note = `Live check ${p.at.slice(0, 10)}: ${p.result}`;
    } else {
      c.note = p ? `Live check ${p.outcome} (${p.at.slice(0, 10)}): ${p.result}` : "Live check not run.";
    }
  }
  writeFileSync(path, JSON.stringify(g, null, 2) + "\n");
  const pass = g.probes.filter((p) => p.outcome === "pass").length;
  report.push(`${g.app.slug}: ${pass}/${g.probes.length} probes passed`);
  for (const p of g.probes.filter((x) => x.outcome !== "pass")) report.push(`   ${p.outcome.toUpperCase()} ${p.check} ${p.target} — ${p.result}`);
}
console.log(report.join("\n"));
