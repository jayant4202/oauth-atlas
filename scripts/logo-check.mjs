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
