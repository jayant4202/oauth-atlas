// Adds a provider logo when a generated guide is promoted to the library (ROADMAP N4).
//
//   npm run logo:add -- <guide-slug> <path/to/logo.svg> --source "<where it came from>" --licence <licence>
//
// It checks the file with the same rules the build uses (no scripts, styles, event handlers or external
// references; a viewBox; ≤ 12 KB), refuses licences outside LOGO_LICENCES, then copies the file to
// public/logos/<slug>.svg and adds a row to public/logos/SOURCES.md. The build then fails if the file
// and its SOURCES row ever drift apart. The licence check itself is a human step: see
// docs/engineering/OPERATIONS.md → "Promote a generated guide's logo".
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkLogo, parseLogoSources, LOGO_LICENCES } from "./logo-check.mjs";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
const force = args.includes("--force") ? (args.splice(args.indexOf("--force"), 1), true) : false;
const source = opt("source");
const licence = opt("licence");
const [slug, file] = args;
const fail = (msg) => { console.error(`logo:add: ${msg}`); process.exit(1); };

if (!slug || !file || !source || !licence) fail('usage: npm run logo:add -- <guide-slug> <file.svg> --source "<origin>" --licence <licence>');
if (!/^[a-z0-9-]{1,60}$/.test(slug)) fail("the guide slug must be lowercase letters, digits and hyphens (as in /g/<slug>)");
if (!LOGO_LICENCES.includes(licence)) fail(`licence must be one of: ${LOGO_LICENCES.join(", ")}`);
if (/[|\n]/.test(source) || source.length > 160) fail("source must be one line, ≤ 160 characters, without |");
if (!existsSync(file)) fail(`file not found: ${file}`);

const body = readFileSync(resolve(file), "utf8").trim();
const problems = checkLogo(`${slug}.svg`, body);
if (problems.length) fail(`${file}: ${problems.join("; ")}`);

const dir = fileURLToPath(new URL("../public/logos/", import.meta.url));
const target = join(dir, `${slug}.svg`);
const sourcesPath = join(dir, "SOURCES.md");
const md = readFileSync(sourcesPath, "utf8");
if ((existsSync(target) || parseLogoSources(md).has(slug)) && !force) fail(`${slug} already has a logo; pass --force to replace it`);

writeFileSync(target, body + "\n");
const row = `| ${slug} | ${source} | ${licence} |`;
// Drop any existing row for this slug. Compare the first cell as text; no regex is built from input
// (CodeQL js/regex-injection, alert #2).
const lines = md.trimEnd().split("\n").filter((l) => !(l.startsWith("|") && l.split("|")[1]?.trim() === slug));
// keep the table sorted by slug
const start = lines.findIndex((l) => /^\|---/.test(l)) + 1;
const table = [...lines.slice(start).filter((l) => l.startsWith("|")), row].sort();
writeFileSync(sourcesPath, [...lines.slice(0, start), ...table].join("\n") + "\n");
console.log(`Added public/logos/${slug}.svg (${licence}). Run \`npm run build\`, check the library row and guide page, and commit both files.`);
