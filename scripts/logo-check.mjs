// Validates a provider logo SVG before it is bundled. Used by build-assets.mjs and tests (TC-LOGO-*).
export const LOGO_MAX_BYTES = 12 * 1024;
export function checkLogo(name, body) {
  const problems = [];
  if (!/^[a-z0-9-]{1,60}\.svg$/.test(name)) problems.push("file name must be <guide-slug>.svg");
  if (Buffer.byteLength(body) > LOGO_MAX_BYTES) problems.push(`larger than ${LOGO_MAX_BYTES} bytes`);
  if (!/^<svg[^>]*\sviewBox="[^"]+"/.test(body.trim())) problems.push("must start with <svg …> and have a viewBox");
  if (/<script|<foreignObject|<iframe|<image|<style/i.test(body)) problems.push("contains a script, style, image or foreign object");
  if (/\son[a-z]+\s*=/i.test(body)) problems.push("contains an event handler attribute");
  for (const m of body.matchAll(/(?:xlink:)?href\s*=\s*"([^"]*)"/gi)) if (!m[1].startsWith("#")) problems.push(`external reference ${m[1]}`);
  if (/url\((?!#)/i.test(body)) problems.push("external url() reference");
  return problems;
}

// Licences that allow us to bundle and serve a logo file (N4). Anything else needs a human decision
// first and a change here, recorded in docs/product/DECISIONS.md.
export const LOGO_LICENCES = ["MIT", "CC0-1.0", "Public domain", "Apache-2.0", "CC-BY-4.0"];

/** Parses public/logos/SOURCES.md → Map(slug → { source, licence }). */
export function parseLogoSources(md) {
  const rows = new Map();
  for (const line of md.split("\n")) {
    const m = /^\|\s*([a-z0-9-]{1,60})\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*$/.exec(line);
    if (m && /[a-z0-9]/.test(m[1])) rows.set(m[1], { source: m[2], licence: m[3] }); // skips the |---| separator
  }
  return rows;
}

/** Every bundled logo needs a SOURCES row with a source and an allowed licence, and every row a file. */
export function checkLogoSources(logoSlugs, sources) {
  const problems = [];
  for (const slug of logoSlugs) {
    const row = sources.get(slug);
    if (!row) problems.push(`${slug}.svg has no row in public/logos/SOURCES.md`);
    else if (!row.source || row.source === "-") problems.push(`${slug}: source is missing`);
    else if (!LOGO_LICENCES.includes(row.licence)) problems.push(`${slug}: licence "${row.licence}" is not in the allowed list (${LOGO_LICENCES.join(", ")})`);
  }
  for (const slug of sources.keys()) if (!logoSlugs.includes(slug)) problems.push(`SOURCES.md lists ${slug} but public/logos/${slug}.svg doesn't exist`);
  return problems;
}
