// User input normalisation and outbound-URL safety.

/** Lowercase, ASCII, hyphenated slug ("Microsoft 365 (Outlook)" → "microsoft-365-outlook"). */
export function slugify(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Validates what a visitor typed: an app name ("Asana") or a website ("asana.com",
 * "https://asana.com/developers"). Returns { ok, kind, query, host?, slug } or { ok:false, reason }.
 * Only printable characters, bounded length; URLs must be public https/http hosts.
 */
export function parseAppQuery(raw, maxLength = 120) {
  if (typeof raw !== "string") return { ok: false, reason: "Enter an app name or website." };
  // eslint-disable-next-line no-control-regex
  const q = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (q.length < 2) return { ok: false, reason: "Enter at least 2 characters." };
  if (q.length > maxLength) return { ok: false, reason: `Keep it under ${maxLength} characters.` };
  if (/[<>{}`\\]/.test(q)) return { ok: false, reason: "Use letters, numbers and basic punctuation only." };

  const looksLikeUrl = /^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(q) && !/\s/.test(q);
  if (/^(https?:\/\/)?\[?[0-9a-f:.]+\]?(:\d+)?(\/|$)/i.test(q) && /\d/.test(q) && /[.:]/.test(q)) return { ok: false, reason: "Use the app's name or public website, not an IP address." };
  if (!looksLikeUrl && /^[a-z][a-z0-9+.-]*:\/\//i.test(q)) return { ok: false, reason: "Use a public website address, e.g. https://asana.com." };
  if (looksLikeUrl) {
    let u;
    try { u = new URL(/^https?:\/\//i.test(q) ? q : `https://${q}`); } catch { return { ok: false, reason: "That website address is not valid." }; }
    const host = u.hostname.toLowerCase();
    if (!isPublicHostname(host)) return { ok: false, reason: "Use a public website address." };
    const base = host.replace(/^www\./, "").split(".").slice(0, -1).join("-") || host;
    return { ok: true, kind: "url", query: `https://${host}${u.pathname === "/" ? "" : u.pathname}`, host, slug: slugify(base) };
  }
  return { ok: true, kind: "name", query: q, slug: slugify(q) };
}

const PRIVATE_V4 = [
  /^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^198\.1[89]\./, /^2(2[4-9]|[3-5]\d)\./,
];

/**
 * True for hostnames an outbound probe may contact: a dotted public DNS name, not an IP literal,
 * not localhost/internal suffixes. (Workers cannot reach private networks anyway; this is defence in
 * depth and keeps the prober from being pointed at metadata-style hosts.)
 */
export function isPublicHostname(host) {
  if (typeof host !== "string" || host.length > 253) return false;
  const h = host.toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9.-]+$/.test(h) || !h.includes(".")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return false; // no IP literals at all (public or private)
  if (PRIVATE_V4.some((re) => re.test(h))) return false;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion)$/.test(h)) return false;
  if (h.split(".").some((label) => label.length === 0 || label.length > 63 || label.startsWith("-") || label.endsWith("-"))) return false;
  return true;
}

/** Only https URLs to public hostnames, no credentials, default port. */
export function isSafeOutboundUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && !u.username && !u.password && (u.port === "" || u.port === "443") && isPublicHostname(u.hostname);
  } catch {
    return false;
  }
}
