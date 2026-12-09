// HTTP helpers: security headers (per portfolio docs/PROTOTYPES.md §2), JSON responses, safe body
// parsing. The page loads only same-origin scripts and styles, plus Cloudflare Turnstile and the
// Cloudflare Web Analytics beacon (cookieless; injected by Cloudflare's edge) when each is enabled.

export function securityHeaders({ turnstile = false, upgradeInsecure = true, webAnalytics = false } = {}) {
  const ts = turnstile ? " https://challenges.cloudflare.com" : "";
  const wa = webAnalytics ? " https://static.cloudflareinsights.com" : "";
  return {
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self'${ts}${wa}`,
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      `connect-src 'self'${webAnalytics ? " https://cloudflareinsights.com" : ""}`,
      `frame-src ${turnstile ? "https://challenges.cloudflare.com" : "'none'"}`,
      "worker-src 'self'",
      "manifest-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      // Production only: WebKit applies this even to http://localhost, which would break local and
      // end-to-end testing over plain HTTP. Production is HTTPS-only (HSTS) either way.
      ...(upgradeInsecure ? ["upgrade-insecure-requests"] : []),
    ].join("; "),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Permitted-Cross-Domain-Policies": "none",
  };
}

export function withHeaders(response, headers) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) if (!r.headers.has(k)) r.headers.set(k, v);
  return r;
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

export function problem(status, code, message, extra = {}, headers = {}) {
  return json({ error: { code, message, ...extra } }, status, headers);
}

/** Reads a JSON body with a hard byte cap. Returns { ok, value } or { ok:false, response }. */
export async function readJson(request, maxBytes = 4096) {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("application/json")) {
    return { ok: false, response: problem(415, "unsupported_media_type", "Send application/json.") };
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) return { ok: false, response: problem(413, "too_large", "Request body is too large.") };
  const text = await request.text();
  if (text.length > maxBytes) return { ok: false, response: problem(413, "too_large", "Request body is too large.") };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, response: problem(400, "bad_json", "Body is not valid JSON.") };
  }
}

/** Same-origin check for state-changing requests (defence in depth on top of SameSite + CSP). */
export function isSameOrigin(request, url, allowed = []) {
  const origin = request.headers.get("origin");
  if (!origin) return true; // non-browser clients; still rate limited
  return origin === url.origin || allowed.includes(origin);
}
