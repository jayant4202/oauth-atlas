// Keeps the documentation usable. The same file in every jayantgoswami.com repository: npm run check:docs
// Rules: links work; every document is in its index; records run newest first; every release can be undone.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), problems = [];
const read = (f) => readFileSync(join(root, f), "utf8"), has = (f) => existsSync(join(root, f));
const need = (ok, message) => { if (!ok) problems.push(message); };
const markdown = (dir) => has(dir) ? readdirSync(join(root, dir)).flatMap((f) => { const p = join(dir, f); return statSync(join(root, p)).isDirectory() ? (dir === "." ? [] : markdown(p)) : f.endsWith(".md") ? [p] : []; }) : [];
const top = markdown("."), docs = [...top, ...markdown("docs")];
const PRODUCT = ["README", "ROADMAP", "DECISIONS"], ENGINEERING = ["README", "ARCHITECTURE", "SETUP", "OPERATIONS", "OBSERVABILITY", "ROLLBACK", "TESTING", "ISSUES", "VERSION-HISTORY"];

for (const f of ["README.md", "CHANGELOG.md", "SECURITY.md", "SOURCES.md", "LICENSE", "docs/README.md", ...PRODUCT.map((n) => `docs/product/${n}.md`), ...ENGINEERING.map((n) => `docs/engineering/${n}.md`)]) need(has(f), `missing: ${f}`);
if (problems.length) finish();

const slug = (h) => h.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
const prose = (text) => text.replace(/^```.*?^```/gms, "");
const anchors = (text) => { const seen = {}; return [...prose(text).matchAll(/^#+ (.+)$/gm)].map(([, h]) => { const s = slug(h), n = seen[s] = (seen[s] ?? -1) + 1; return n ? `${s}-${n}` : s; }); };
for (const doc of docs) for (const [, link] of prose(read(doc)).replace(/`[^`\n]*`/g, "").matchAll(/\]\(([^)\s]+)\)/g)) {
  if (/^(https?|mailto):/.test(link)) continue;
  const [path, hash] = link.split("#"), target = path ? join(dirname(doc), path) : doc;
  if (!has(target)) need(false, `broken link: ${doc} → ${link}`);
  else if (hash && target.endsWith(".md")) need(anchors(read(target)).includes(decodeURIComponent(hash)), `no such heading: ${doc} → ${link}`);
}
for (const f of top) need(f === "README.md" || read("docs/README.md").includes(`](../${f})`), `not listed in docs/README.md: ${f}`);
for (const f of markdown("docs").filter((f) => f !== "docs/README.md")) {
  const index = f.endsWith("README.md") ? join(dirname(dirname(f)), "README.md") : join(dirname(f), "README.md");
  need(has(index) && read(index).includes(`](${relative(dirname(index), f)})`), `not listed in ${index}: ${f}`);
}

const { version } = JSON.parse(read("package.json")), weight = (v) => v.split(".").reduce((n, x) => n * 1000 + Number(x), 0);
const versions = (f) => [...read(f).matchAll(/^## \[?v?(\d+\.\d+\.\d+)\]?/gm)].map((m) => m[1]);
for (const f of ["CHANGELOG.md", "docs/engineering/VERSION-HISTORY.md"]) {
  const list = versions(f); need(list[0] === version, `${f} should start with ${version}, not ${list[0]}`);
  need(list.every((v, i) => !i || weight(v) < weight(list[i - 1])), `${f} should run newest first`);
}
for (const entry of read("docs/engineering/VERSION-HISTORY.md").split(/^## (?=\[?v?\d)/m).slice(1)) need(/roll(ing|ed)? ?back/i.test(entry), `no rollback plan: ${entry.split("\n")[0]}`);
if (has("package-lock.json")) need(JSON.parse(read("package-lock.json")).version === version, "package-lock.json has another version");
finish();

function finish() {
  console.log(problems.length ? `✗ ${problems.length} documentation problem(s)\n  ${problems.join("\n  ")}` : `✓ ${docs.length} documents: links, indexes, order and rollback plans are in place`);
  process.exit(problems.length ? 1 : 0);
}
