// OAuth Atlas front end. Vanilla JS, no dependencies, no innerHTML: every piece of text (including
// everything agents wrote) is inserted with textContent, and links are limited to https URLs.
//
// Resilience model (docs/engineering/ARCHITECTURE.md → "Front-end resilience"):
//  - every request has a timeout; GETs retry with backoff and honour Retry-After;
//  - errors are classified (offline, timeout, network, rate limited, server, not found) with a clear
//    message, a retry button and the request's trace reference;
//  - a slow view can never overwrite a newer one (render tokens);
//  - live runs survive a dropped stream by polling; the service worker serves saved copies offline;
//  - uncaught errors and server failures are reported (small, redacted) to /api/client-error.

const $view = document.getElementById("view");
/** Replaces the main view; nested arrays from conditional sections are flattened and empties skipped. */
const showNow = (...kids) => $view.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const state = { config: null, library: null, guides: new Map(), fresh: new Set() };

// ---------- tiny DOM helpers ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "href") { const safe = safeHref(v); if (safe) el.setAttribute("href", safe); }
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
/** Only same-site paths, in-page anchors and https URLs become links (no javascript:, data:, http:). */
function safeHref(v) {
  const s = String(v);
  if (/^#[A-Za-z0-9_-]{1,80}$/.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const ext = (url, text) => safeHref(url)
  ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "ext" }, text || hostOf(url), icon("external", "i-xs"))
  : h("span", {}, text || "");
let toastTimer;
function toast(msg, kind = "") {
  document.querySelector(".toast")?.remove();
  const t = h("div", { class: `toast ${kind}`, role: "status" }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2600);
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode or full */ } },
};

// ---------- icons (inline SVG built with the DOM API; stroke icons on a 24px grid) ----------
const ICONS = {
  clock: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", "M12 7v5l3 2"],
  hourglass: ["M6 3h12", "M6 21h12", "M7 3c0 6 10 6 10 9s-10 3-10 9", "M17 3c0 6-10 6-10 9s10 3 10 9"],
  shield: ["M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"],
  link: ["M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1", "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  copy: ["M10 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z", "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"],
  printer: ["M7 9V3h10v6", "M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2", "M7 14h10v7H7z"],
  refresh: ["M20 11a8 8 0 1 0-2.3 5.7", "M20 4v7h-7"],
  user: ["M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8", "M4 21c0-4 4-6 8-6s8 2 8 6"],
  bot: ["M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z", "M12 4v4", "M9 13v1", "M15 13v1"],
  building: ["M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16", "M16 9h2a2 2 0 0 1 2 2v10", "M8 7h4", "M8 11h4", "M8 15h4", "M3 21h18"],
  arrow: ["M5 12h14", "M13 6l6 6-6 6"],
  back: ["M19 12H5", "M11 6l-6 6 6 6"],
  search: ["M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14", "M20 20l-4-4"],
  external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"],
  check: ["M5 12l5 5 9-9"],
  alert: ["M12 3l10 18H2z", "M12 10v4", "M12 17v.5"],
  offline: ["M3 3l18 18", "M8.5 16.5a5 5 0 0 1 7 0", "M5 12.9a10 10 0 0 1 4.2-2.6", "M2 8.8a15 15 0 0 1 4.2-2.9", "M17.5 10.4A10 10 0 0 1 19 12.9", "M12 20h.01"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  sun: ["M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8", "M12 2v2", "M12 20v2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M2 12h2", "M20 12h2", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"],
  monitor: ["M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M8 20h8", "M12 16v4"],
  spark: ["M12 3v4", "M12 17v4", "M3 12h4", "M17 12h4", "M6 6l2.5 2.5", "M15.5 15.5L18 18", "M6 18l2.5-2.5", "M15.5 8.5L18 6"],
};
const SVGNS = "http://www.w3.org/2000/svg";
function icon(name, cls = "") {
  const svg = document.createElementNS(SVGNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", `icon ${cls}`.trim());
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const d of ICONS[name] || []) {
    const p = document.createElementNS(SVGNS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

// ---------- formatting ----------
const LEVEL = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
const LEVEL_ORDER = { easy: 1, moderate: 2, hard: 3, very_hard: 4 };
const GATE = {
  self_serve: "Self-serve — no provider review",
  optional_review: "Review only to be listed",
  required_review: "Provider review required",
  security_assessment: "Review + security assessment",
  partner_approval: "Partner approval for API access",
};
const GATE_SHORT = { self_serve: "Self-serve", optional_review: "Review to list", required_review: "Review required", security_assessment: "Security assessment", partner_approval: "Partner approval" };
const OWNER = { agent: ["bot", "Agent can do"], you: ["user", "You"], provider: ["building", "Provider"] };
const EV = {
  tested: ["Tested", "Shown by a live check an agent ran against the provider."],
  sourced: ["Sourced", "Stated in a cited page the research agent retrieved."],
  uncertain: ["Uncertain", "Inferred, community-only, conflicting or estimated. Confirm before relying on it."],
};
const num = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
function range(min, max, unit) {
  if (!max) return "None";
  return min === max ? `${num(min)} ${unit}` : `${num(min)}–${num(max)} ${unit}`;
}
function waitLabel(min, max) {
  if (!max) return "No wait";
  if (max <= 1) return "≤ 1 day";
  if (!min) return max >= 14 ? `Up to ${Math.round(max / 7)} weeks` : `Up to ${num(max)} days`;
  if (max >= 14) return min < 7 ? `${num(min)} days – ${Math.round(max / 7)} weeks` : `${Math.round(min / 7)}–${Math.round(max / 7)} weeks`;
  return `${num(min)}–${num(max)} days`;
}
function dateLabel(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso || "") : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
const levelBadge = (lvl, score) => h("span", { class: `badge lvl-${lvl}` }, `${LEVEL[lvl] || lvl}${score ? ` · ${score}/5` : ""}`);
const evBadge = (status, text) => h("span", { class: `ev ev-${status}`, title: EV[status]?.[1] || "" }, h("span", { class: "ev-dot", "aria-hidden": "true" }), text || EV[status]?.[0] || status);
const meter = (level, score) => h("span", { class: `meter lvl-text-${level}`, role: "img", "aria-label": `Difficulty ${score} of 5` }, ...[1, 2, 3, 4, 5].map((i) => h("span", { class: i <= score ? "on" : "" })));
const HUES = 8;
const hueOf = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES;
const monogram = (name, cls = "") => h("span", { class: `mono hue-${hueOf(name)} ${cls}`.trim(), "aria-hidden": "true" }, String(name).replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?");
/** Logo URLs come from the API but are only used if they point at this site's bundled, hashed logos. */
const safeLogo = (u) => (typeof u === "string" && /^\/logos\/[a-z0-9-]{1,60}\.svg(\?v=[\w-]{10})?$/.test(u) ? u : null);
/** The provider's logo on a neutral tile, or its monogram when there is no logo (or it fails to load). */
function brandMark(name, logo, cls = "") {
  const src = safeLogo(logo);
  if (!src) return monogram(name, cls);
  const img = h("img", { src, alt: "", width: "28", height: "28", decoding: "async", loading: "lazy" });
  const tile = h("span", { class: `logo-tile ${cls}`.trim(), "aria-hidden": "true" }, img);
  img.addEventListener("error", () => tile.replaceWith(monogram(name, cls)), { once: true });
  return tile;
}

// ---------- error reporting (small, redacted server-side, rate-limited here) ----------
const reported = new Set();
function report(kind, info = {}) {
  if (state.config?.client?.errorReporting === false || reported.size >= 8) return;
  const message = String(info.message || "").slice(0, 300);
  const key = `${kind}:${info.code || ""}:${message}`;
  if (reported.has(key)) return;
  reported.add(key);
  const body = JSON.stringify({ kind, message, code: info.code, status: info.status, trace: info.trace, path: location.pathname, build: state.config?.build?.commit });
  try { fetch("/api/client-error", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => {}); } catch { /* best effort */ }
}
window.addEventListener("error", (e) => { if (e.error || e.message) report("error", { message: e.message || String(e.error) }); });
window.addEventListener("unhandledrejection", (e) => report("unhandledrejection", { message: e.reason?.message || String(e.reason) }));

// ---------- colour theme (dark default · light · system) ----------
// /theme.js applies the saved choice before first paint; this is the picker. The choice is stored on
// this device only (localStorage "oa-theme"); nothing is sent to the server.
const THEMES = [["dark", "Dark", "moon"], ["light", "Light", "sun"], ["system", "System", "monitor"]];
const themeNow = () => { const t = document.documentElement.getAttribute("data-theme"); return THEMES.some(([k]) => k === t) ? t : "dark"; };
const osLight = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  const dark = t === "dark" || (t === "system" && !osLight?.matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#0d1017" : "#ffffff"));
}
function themePicker() {
  const btn = document.getElementById("theme-btn");
  const menu = document.getElementById("theme-menu");
  if (!btn || !menu) return;
  const items = THEMES.map(([key, label, ic]) => h("button", { type: "button", role: "menuitemradio", class: "theme-item", "data-theme-choice": key, tabindex: "-1" }, icon(ic, "i-sm"), label, icon("check", "i-xs tick")));
  menu.replaceChildren(...items);
  const sync = () => {
    const t = themeNow();
    const [, label, ic] = THEMES.find(([k]) => k === t);
    btn.replaceChildren(icon(ic));
    btn.setAttribute("aria-label", `Colour theme: ${label}`);
    btn.setAttribute("title", `Colour theme: ${label}`);
    items.forEach((it) => it.setAttribute("aria-checked", String(it.dataset.themeChoice === t)));
  };
  const open = (focusIdx) => {
    menu.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    (items[focusIdx ?? THEMES.findIndex(([k]) => k === themeNow())] || items[0]).focus();
  };
  const close = (refocus = true) => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (refocus) btn.focus();
  };
  const choose = (t) => {
    applyTheme(t);
    try { localStorage.setItem("oa-theme", t); } catch { /* private mode: applies to this page only */ }
    sync();
    close();
  };
  btn.addEventListener("click", () => (menu.hidden ? open() : close()));
  btn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp" ? items.length - 1 : 0); }
  });
  menu.addEventListener("click", (e) => { const it = e.target.closest("[data-theme-choice]"); if (it) choose(it.dataset.themeChoice); });
  menu.addEventListener("keydown", (e) => {
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === "Home") { e.preventDefault(); items[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === "Tab") close(false);
  });
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !e.target.closest(".theme")) close(false); });
  osLight?.addEventListener?.("change", () => { if (themeNow() === "system") applyTheme("system"); });
  // Another tab changed the theme: follow it.
  window.addEventListener("storage", (e) => { if (e.key === "oa-theme" && THEMES.some(([k]) => k === e.newValue)) { applyTheme(e.newValue); sync(); } });
  sync();
}
themePicker();

// ---------- API (timeouts, retries, classification, offline) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

/** Turns a failed response into a visitor-friendly message and a stable code. */
function classifyStatus(status, data) {
  const server = data?.error;
  if (server?.code === "offline") return { code: "offline", message: server.message };
  if (status === 429) return { code: "rate_limited", message: server?.message || "Too many requests right now. Wait a moment and try again." };
  if (status === 404) return { code: "not_found", message: server?.message || "We couldn’t find that." };
  if (status === 408 || status === 504 || status === 524) return { code: "timeout", message: "The server took too long to respond. Please try again." };
  if ([502, 503, 520, 521, 522, 523, 530].includes(status)) return { code: server?.code || "unavailable", message: server?.message || "The service is temporarily unavailable. Please try again in a moment." };
  if (status >= 500) return { code: server?.code || "server", message: server?.message || "Something went wrong on our side. Please try again." };
  return { code: server?.code || `http_${status}`, message: server?.message || `The request failed (${status}).` };
}

/**
 * JSON fetch with a timeout. GETs are retried twice with backoff (or the server's Retry-After, up to
 * 8 s) on network errors, timeouts and transient statuses. The returned data carries a hidden
 * `__offline` flag when the service worker answered from its saved copy.
 */
async function api(path, opts = {}) {
  const method = (opts.method || "GET").toUpperCase();
  const attempts = opts.retries ?? (method === "GET" ? 3 : 1);
  const timeoutMs = opts.timeoutMs || state.config?.client?.timeoutMs || 15000;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(lastErr?.retryAfterMs ?? 600 * i * i);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(path, { method, body: opts.body, signal: ctrl.signal, cache: opts.fresh ? "no-cache" : "default", headers: { accept: "application/json", ...(opts.body ? { "content-type": "application/json" } : {}) } });
      const trace = res.headers.get("x-trace-id") || undefined;
      const isJson = (res.headers.get("content-type") || "").includes("json");
      const data = isJson ? await res.json().catch(() => ({})) : {};
      if (res.ok) {
        if (data && typeof data === "object") Object.defineProperty(data, "__offline", { value: res.headers.get("x-oa-offline") === "1" });
        return data;
      }
      const { code, message } = classifyStatus(res.status, data);
      const ra = Number(res.headers.get("retry-after"));
      lastErr = Object.assign(new Error(message), { status: res.status, code, trace, retryable: RETRYABLE.has(res.status) && code !== "offline", retryAfterMs: ra > 0 && ra <= 8 ? ra * 1000 : undefined });
      if (!lastErr.retryable || (res.status === 429 && !(ra > 0 && ra <= 8))) break;
    } catch (e) {
      const offline = navigator.onLine === false;
      const timedOut = e?.name === "AbortError";
      lastErr = Object.assign(new Error(offline ? "You’re offline. Reconnect and try again." : timedOut ? "The server took too long to respond. Your connection may be slow." : "Couldn’t reach the server. Check your connection."),
        { code: offline ? "offline" : timedOut ? "timeout" : "network", retryable: true });
      if (offline) break;
      if (timedOut && i >= 1) break; // a hung server: one retry, then tell the visitor
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastErr.status >= 500 && lastErr.code !== "offline") report("api", { message: `${method} ${path.split("?")[0]}: ${lastErr.message}`, code: lastErr.code, status: lastErr.status, trace: lastErr.trace });
  throw lastErr;
}
async function config() {
  return (state.config ||= await api("/api/config", { retries: 2, timeoutMs: 8000 }).catch(() => ({ generation: { enabled: false, reason: "unreachable" } })));
}
async function library(force = false) {
  if (!state.library || force) {
    const data = await api("/api/guides");
    state.library = { guides: data.guides, offline: data.__offline };
  }
  return state.library;
}
/** Guide JSON with a short in-memory cache, so hover-prefetch makes opening a guide instant. */
function fetchGuide(slug, version) {
  const key = `${slug}@${version || ""}`;
  const hit = state.guides.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.promise;
  // After this visitor changed the guide (feedback queued a re-check), skip the 60 s HTTP cache once.
  const fresh = state.fresh.delete(slug);
  const promise = api(`/api/guides/${encodeURIComponent(slug)}${version ? `?version=${encodeURIComponent(version)}` : ""}`, { fresh });
  state.guides.set(key, { at: Date.now(), promise });
  promise.catch(() => state.guides.delete(key));
  return promise;
}
const canPrefetch = () => navigator.onLine !== false && !navigator.connection?.saveData;

// ---------- connectivity banner + offline support ----------
const $net = document.getElementById("netbar");
function updateNet() {
  const offline = navigator.onLine === false;
  $net.hidden = !offline;
  $net.replaceChildren(...(offline ? [icon("offline", "i-sm"), " You’re offline. Guides you’ve opened before still work; generating new guides needs a connection."] : []));
}
window.addEventListener("online", () => { updateNet(); toast("Back online", "ok"); });
window.addEventListener("offline", updateNet);
updateNet();
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => { /* optional enhancement */ }));
}

/** Full-page error with a retry button and the request's trace reference (for support). */
function errorView(e, retry) {
  const heading = { offline: "You’re offline", network: "Connection problem", timeout: "This is taking too long", rate_limited: "Slow down a little", not_found: "Not found" }[e.code]
    || (e.status >= 500 || e.code === "unavailable" ? "Service hiccup" : "Something went wrong");
  return h("div", { class: "empty" },
    h("div", { class: "empty-icon" }, icon(e.code === "offline" || e.code === "network" ? "offline" : "alert")),
    h("h1", {}, heading),
    h("p", { class: "muted" }, e.message),
    h("div", { class: "row center" },
      retry && e.code !== "not_found" ? h("button", { class: "btn btn-primary", type: "button", onclick: retry }, icon("refresh", "i-sm"), "Try again") : null,
      h("a", { class: "btn", href: "/" }, "Back to the library")),
    e.trace ? h("p", { class: "small muted mt" }, "Reference: ", h("code", {}, e.trace)) : null);
}
const skeleton = (n = 6) => h("div", { class: "grid", "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: "card skel" }, h("div", { class: "row" }, h("div", { class: "skel-box" }), h("div", { class: "skel-line w60" })), h("div", { class: "skel-line" }), h("div", { class: "skel-line w80" }), h("div", { class: "skel-line w40" }))));

// ---------- router ----------
let renderSeq = 0;
/** `state.autostart` marks an in-app request to start generating (see viewNew); a pasted or cross-site link never carries it. */
function navigate(path, replace = false, navState = {}) {
  if (replace) history.replaceState(navState, "", path); else history.pushState(navState, "", path);
  render();
}
/** decodeURIComponent that returns null instead of throwing on a malformed address (e.g. /g/%E0). */
const decode = (s) => { try { return decodeURIComponent(s); } catch { return null; } };
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-nav], a[href^='/']");
  if (!a || a.target === "_blank" || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.getAttribute("href").endsWith(".md")) return;
  const href = a.getAttribute("href");
  if (href.startsWith("#")) return;
  e.preventDefault();
  if (href === location.pathname + location.search) return;
  navigate(href, false, a.hasAttribute("data-autostart") ? { autostart: true } : {});
});
window.addEventListener("popstate", () => render());
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.metaKey || e.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  const s = document.querySelector("input[type=search]");
  if (s) { e.preventDefault(); s.focus(); }
});

async function render(opts = {}) {
  const my = ++renderSeq;
  const current = () => my === renderSeq;
  /** View-scoped show(): a slow, superseded view can never overwrite the newer page. */
  const show = (...kids) => { if (current()) showNow(...kids); };
  const quiet = opts.quiet === true; // background refresh: no loading placeholder, keep scroll and focus
  const path = location.pathname;
  document.getElementById("card-dialog")?.close(); // a route change closes any open card
  for (const a of document.querySelectorAll("nav a")) {
    const on = a.getAttribute("href") === path || (path.startsWith("/g/") && a.getAttribute("href") === "/") || (path.startsWith("/runs/") && a.getAttribute("href") === "/new");
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (!quiet) {
    showNow(path === "/" ? [h("div", { class: "hero skel-hero" }), skeleton()] : h("div", { class: "loading", "aria-busy": "true" }, h("span", { class: "spinner", "aria-hidden": "true" }), "Loading…"));
    setTimeout(() => {
      if (current() && $view.querySelector("[aria-busy=true]") && !$view.querySelector(".slow")) $view.prepend(h("p", { class: "callout slow", role: "status" }, "Still loading. Your connection seems slow; we’ll keep trying."));
    }, 6000);
  }
  try {
    if (path === "/") await viewHome(show);
    else if (path.startsWith("/g/") && decode(path.slice(3)) != null) await viewGuide(decode(path.slice(3)), show);
    else if (path === "/new") await viewNew(show);
    else if (path.startsWith("/runs/")) await viewRun(path.slice(6), show);
    else if (path === "/about") viewAbout(show);
    else { document.title = "Page not found — OAuth Atlas"; show(errorView({ code: "not_found", message: "There’s no page at this address." })); }
  } catch (e) {
    if (!current()) return;
    if (e.code !== "network" && e.code !== "offline" && e.code !== "timeout" && !e.status) report("render", { message: e.message });
    show(errorView(e, () => render()));
  }
  if (quiet || !current()) return;
  // Move focus to the new page for screen readers, unless the visitor is using the theme menu or a
  // dialog while the page loaded (taking focus from them would close what they were working in).
  if (!document.activeElement?.closest?.(".theme, dialog")) $view.focus({ preventScroll: true });
  if (!location.hash) window.scrollTo(0, 0);
}

// ---------- Home / library ----------
const SORTS = {
  name: ["Name A–Z", (a, b) => a.name.localeCompare(b.name)],
  easiest: ["Easiest first", (a, b) => (LEVEL_ORDER[a.difficulty] - LEVEL_ORDER[b.difficulty]) || (a.difficulty_score - b.difficulty_score) || a.name.localeCompare(b.name)],
  hardest: ["Hardest first", (a, b) => (LEVEL_ORDER[b.difficulty] - LEVEL_ORDER[a.difficulty]) || (b.difficulty_score - a.difficulty_score) || a.name.localeCompare(b.name)],
  wait: ["Shortest wait", (a, b) => (a.wait_days_max - b.wait_days_max) || a.name.localeCompare(b.name)],
  verified: ["Recently verified", (a, b) => String(b.last_verified).localeCompare(String(a.last_verified)) || a.name.localeCompare(b.name)],
};

async function viewHome(show) {
  document.title = "OAuth Atlas — how hard is it to ship an OAuth app?";
  const [lib, cfg] = await Promise.all([library(), config()]);
  const guides = lib.guides;
  const params = new URLSearchParams(location.search);
  let filter = LEVEL[params.get("level")] ? params.get("level") : "all";
  let sort = SORTS[params.get("sort")] ? params.get("sort") : "name";
  let q = params.get("q") || "";

  const syncUrl = () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (filter !== "all") p.set("level", filter);
    if (sort !== "name") p.set("sort", sort);
    const next = `/${p.toString() ? `?${p}` : ""}`;
    if (next !== location.pathname + location.search) history.replaceState({}, "", next);
  };

  const input = h("input", { type: "search", id: "q", placeholder: "Search apps or paste a website", "aria-label": "App name or website", value: q, maxlength: cfg.maxQueryLength || 120, autocomplete: "off", spellcheck: "false", enterkeyhint: "search" });
  const grid = h("div", { class: "grid", id: "library" });
  const status = h("p", { class: "result-count", "aria-live": "polite" });
  const genBtn = h("button", { class: "btn btn-primary", type: "submit" }, "Find or generate");

  const matches = (g, needle) => !needle || g.name.toLowerCase().includes(needle) || g.slug.includes(needle.replace(/[^a-z0-9]+/g, "-")) || (g.website || "").toLowerCase().includes(needle) || (g.category || "").toLowerCase().includes(needle);
  const draw = () => {
    const needle = q.trim().toLowerCase();
    const list = guides.filter((g) => (filter === "all" || g.difficulty === filter) && matches(g, needle)).sort(SORTS[sort][1]);
    clampObserver?.disconnect();
    grid.replaceChildren(...list.map(card));
    for (const c of chips.querySelectorAll(".chip")) {
      const lvl = c.dataset.level;
      c.querySelector(".count").textContent = String(guides.filter((g) => (lvl === "all" || g.difficulty === lvl) && matches(g, needle)).length);
    }
    if (!list.length) {
      status.replaceChildren();
      grid.replaceChildren(h("div", { class: "card empty-card" },
        h("h3", { class: "mt0" }, needle ? `No guide for “${q.trim()}” yet` : "No guides match this filter"),
        needle
          ? h("p", { class: "muted" }, cfg.generation?.enabled ? "Agents can research it now. It takes about 2–4 minutes and every claim is labelled with its evidence." : "Live generation is off on this deployment, so only the library is available.")
          : h("p", { class: "muted" }, "Try another difficulty level."),
        needle && cfg.generation?.enabled ? h("a", { class: "btn btn-primary", href: `/new?q=${encodeURIComponent(q.trim())}`, "data-autostart": true }, icon("spark", "i-sm"), `Generate a guide for “${q.trim()}”`) : h("button", { class: "btn", type: "button", onclick: () => { q = ""; input.value = ""; filter = "all"; setChip(); syncUrl(); draw(); } }, "Clear search and filters")));
    } else status.textContent = list.length === guides.length ? `${guides.length} guides` : `Showing ${list.length} of ${guides.length} guides`;
  };
  input.addEventListener("input", () => { q = input.value; syncUrl(); draw(); });

  const form = h("form", { class: "search", role: "search", onsubmit: (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) { input.focus(); return; }
    const lc = val.toLowerCase();
    const exact = guides.find((g) => g.name.toLowerCase() === lc || g.slug === lc || hostOf(g.website || "") === hostOf(/^https?:/.test(lc) ? lc : `https://${lc}`));
    if (exact) return navigate(`/g/${exact.slug}`);
    navigate(`/new?q=${encodeURIComponent(val)}`, false, { autostart: true });
  } }, h("span", { class: "search-icon" }, icon("search")), input, genBtn);

  const setChip = () => chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.level === filter)));
  const chips = h("div", { class: "chips", role: "group", "aria-label": "Filter by difficulty" },
    ...["all", "easy", "moderate", "hard", "very_hard"].map((lvl) => h("button", {
      class: `chip${lvl === "all" ? "" : ` chip-${lvl}`}`, type: "button", "data-level": lvl, "aria-pressed": String(filter === lvl),
      onclick: () => { filter = lvl; setChip(); syncUrl(); draw(); },
    }, lvl === "all" ? "All" : LEVEL[lvl], h("span", { class: "count" }))));
  const sorter = h("select", { class: "select", "aria-label": "Sort guides", onchange: (e) => { sort = e.target.value; syncUrl(); draw(); } },
    ...Object.entries(SORTS).map(([k, [label]]) => h("option", { value: k, selected: k === sort || null }, label)));

  const gates = new Set(guides.map((g) => g.gate_type)).size;
  const claims = guides.reduce((n, g) => n + g.claims_tested + g.claims_sourced + g.claims_uncertain, 0);
  const longest = Math.max(0, ...guides.map((g) => g.wait_days_max || 0));

  show(
    lib.offline ? h("div", { class: "callout warn" }, icon("offline", "i-sm"), " You’re seeing the library saved on this device. It may be out of date.") : null,
    h("section", { class: "hero" },
      h("p", { class: "eyebrow" }, "OAuth app setup and approval, researched by agents"),
      h("h1", {}, "Know what it takes to ship an OAuth app ", h("span", { class: "nowrap" }, "before you start.")),
      h("p", { class: "lede" }, "Each guide shows how hard it is, how long you’ll wait for approval, what can block you, and which steps an agent can do for you. Every claim is labelled tested, sourced or uncertain."),
      form,
      h("p", { class: "hint" }, "Not in the library? Enter the name or website and agents will research the provider, test its OAuth endpoints and write a guide in a few minutes. ", h("span", { class: "kbd-hint" }, "Press ", h("kbd", {}, "/"), " to search."))),
    h("dl", { class: "stats" },
      h("div", {}, h("dt", {}, "Providers"), h("dd", {}, String(guides.length))),
      h("div", {}, h("dt", {}, "Approval gate types"), h("dd", {}, String(gates))),
      h("div", {}, h("dt", {}, "Evidence-labelled claims"), h("dd", {}, String(claims))),
      h("div", {}, h("dt", {}, "Longest approval wait"), h("dd", {}, longest ? waitLabel(0, longest).replace("Up to ", "") : "—"))),
    h("div", { class: "toolbar-row" }, chips, h("label", { class: "sort" }, h("span", { class: "small muted" }, "Sort"), sorter)),
    h("h2", { class: "sr-only" }, "Provider guides"),
    h("div", { class: "row between legend" }, status, h("span", { class: "row small muted gap-sm" }, "Evidence:", evBadge("tested"), evBadge("sourced"), evBadge("uncertain"))),
    grid,
  );
  draw();
}

// Cards: every card has the same anatomy and fixed-height regions (title ≤ 2 lines, summary ≤ 3 lines),
// so rows line up. The title link stretches over the whole card; when the title or summary is cut
// off, a "See more" button opens the full card in a dialog. Everything else behaves as before.
const clampObserver = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => entries.forEach((e) => e.target.__checkClamp?.())) : null;
function watchClamp(el, parts, btn) {
  const check = () => { btn.hidden = !parts.some((x) => x && (x.scrollHeight - x.clientHeight > 1 || x.scrollWidth - x.clientWidth > 1)); };
  el.__checkClamp = check;
  clampObserver?.observe(el);
  requestAnimationFrame(check);
}
const claimTotal = (g) => g.claims_tested + g.claims_sourced + g.claims_uncertain;
function factList(g) {
  return h("dl", { class: "facts" },
    h("div", {}, h("dt", {}, icon("clock", "i-xs"), "Hands-on time"), h("dd", {}, range(g.hands_on_hours_min, g.hands_on_hours_max, "hours"))),
    h("div", {}, h("dt", {}, icon("hourglass", "i-xs"), "Approval wait"), h("dd", {}, g.wait_days_max ? waitLabel(g.wait_days_min, g.wait_days_max) : "None")),
    h("div", {}, h("dt", {}, icon("shield", "i-xs"), "Approval gate"), h("dd", {}, GATE_SHORT[g.gate_type] || g.gate_type)),
    h("div", {}, h("dt", {}, icon("spark", "i-xs"), "Difficulty"), h("dd", {}, meter(g.difficulty, g.difficulty_score))));
}
function evidenceBar(g) {
  const seg = (status, n) => { const s = h("span", { class: `seg seg-${status}`, title: `${n} ${EV[status][0].toLowerCase()}` }); s.style.flexGrow = String(n); return n ? s : null; };
  return h("div", { class: "evbar", role: "img", "aria-label": `${g.claims_tested} tested, ${g.claims_sourced} sourced, ${g.claims_uncertain} uncertain claims` },
    seg("tested", g.claims_tested), seg("sourced", g.claims_sourced), seg("uncertain", g.claims_uncertain));
}
const cardMeta = (g) => h("span", { class: "small muted" }, `${claimTotal(g) || 0} claims · verified ${dateLabel(g.last_verified)}`,
  g.origin === "generated" ? h("span", { class: "tag" }, "agent-generated") : null,
  g.needs_recheck ? h("span", { class: "tag tag-warn", title: "Live checks changed or readers reported a problem; queued for a re-check" }, "needs re-check") : null);

function card(g) {
  const prefetch = () => { if (canPrefetch()) fetchGuide(g.slug).catch(() => {}); };
  const title = h("h3", { class: "card-name" }, h("a", { class: "card-link", href: `/g/${g.slug}`, onfocus: prefetch }, g.name));
  const summary = h("p", { class: "card-summary" }, g.summary || "");
  const more = h("button", { type: "button", class: "see-more", hidden: true, "aria-haspopup": "dialog", "aria-label": `See more about ${g.name}`,
    onclick: (e) => openCardDetails(g, e.currentTarget) }, "See more");
  const el = h("article", { class: "card app-card", onpointerenter: prefetch },
    h("div", { class: "card-head" },
      brandMark(g.name, g.logo),
      h("div", { class: "card-title" }, title, h("span", { class: "small muted card-cat" }, g.category || hostOf(g.website || ""))),
      levelBadge(g.difficulty)),
    h("div", { class: "card-body" }, summary, more),
    factList(g),
    evidenceBar(g),
    h("div", { class: "card-foot" }, cardMeta(g), h("span", { class: "card-cta", "aria-hidden": "true" }, "View guide", icon("arrow", "i-sm"))));
  watchClamp(el, [title, summary, el.querySelector(".card-cat")], more);
  return el;
}

/** The whole card, nothing cut off, in a modal dialog (Esc, the close button or the backdrop closes it). */
function openCardDetails(g, opener) {
  document.getElementById("card-dialog")?.close();
  const dlg = h("dialog", { id: "card-dialog", class: "card-dialog", "aria-labelledby": "card-dialog-title" });
  const close = () => dlg.close();
  dlg.append(h("div", { class: "dialog-inner" },
    h("div", { class: "card-head" },
      brandMark(g.name, g.logo),
      h("div", { class: "card-title" }, h("h2", { id: "card-dialog-title" }, g.name), h("span", { class: "small muted" }, g.category || hostOf(g.website || ""))),
      h("button", { type: "button", class: "btn btn-ghost icon-btn dialog-close", "aria-label": "Close", onclick: close }, icon("close"))),
    h("div", { class: "row gap-sm" }, levelBadge(g.difficulty, g.difficulty_score), g.website ? ext(g.website, hostOf(g.website)) : null),
    h("p", { class: "dialog-summary" }, g.summary || ""),
    factList(g),
    evidenceBar(g),
    h("p", { class: "row small muted gap-sm" }, evBadge("tested"), String(g.claims_tested), evBadge("sourced"), String(g.claims_sourced), evBadge("uncertain"), String(g.claims_uncertain)),
    h("div", { class: "card-foot" }, cardMeta(g), h("a", { class: "btn btn-primary", href: `/g/${g.slug}`, onclick: close }, "View guide", icon("arrow", "i-sm")))));
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); }); // backdrop
  dlg.addEventListener("close", () => { dlg.remove(); if (opener?.isConnected) opener.focus(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === "function") dlg.showModal();
  else { dlg.remove(); navigate(`/g/${g.slug}`); }
}

// ---------- Guide ----------
async function viewGuide(slug, show) {
  const ver = new URLSearchParams(location.search).get("version");
  const data = await fetchGuide(slug, ver).catch((e) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (!data) {
    document.title = "No guide yet — OAuth Atlas";
    show(h("div", { class: "empty" }, h("div", { class: "empty-icon" }, icon("search")), h("h1", {}, "No guide for this app yet"),
      h("p", { class: "muted" }, "Agents can research it now. It takes about 2–4 minutes."),
      h("div", { class: "row center" }, h("a", { class: "btn btn-primary", href: `/new?q=${encodeURIComponent(slug.replace(/-/g, " "))}`, "data-autostart": true }, icon("spark", "i-sm"), "Generate this guide"), h("a", { class: "btn", href: "/" }, "Back to the library"))));
    return;
  }
  const g = data.guide;
  document.title = `${g.app.name} OAuth app setup — OAuth Atlas`;
  const claims = new Map(g.claims.map((c) => [c.id, c]));
  const sources = new Map(g.sources.map((s) => [s.id, s]));
  const progressKey = `progress:${slug}:v${data.version}`;
  const done = new Set(store.get(progressKey, []));

  const refBadges = (ids) => {
    const list = (ids || []).map((id) => claims.get(id)).filter(Boolean);
    if (!list.length) return null;
    return h("span", { class: "refs" }, ...list.map((c) => {
      const b = evBadge(c.status, c.id);
      b.title = `${EV[c.status][0]}: ${c.text}${c.note ? ` — ${c.note}` : ""}`;
      return h("a", { href: `#claim-${c.id}`, class: "ev-link", "aria-label": `Claim ${c.id}, ${EV[c.status][0]}` }, b);
    }));
  };
  const stat = (iconName, label, value, note, extra) => h("div", { class: "card stat" }, h("div", { class: "label" }, icon(iconName, "i-xs"), label), h("div", { class: "value" }, value), extra || null, h("div", { class: "note" }, note));

  const totalSteps = g.phases.reduce((n, p) => n + p.steps.length, 0);
  const progressBar = h("span", { class: "progress-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(totalSteps), "aria-label": "Steps done" }, h("span", {}));
  const progressText = h("span", { class: "small muted" });
  const updateProgress = () => {
    const n = [...done].length;
    progressText.textContent = `${n} of ${totalSteps} steps done · saved in this browser`;
    progressBar.setAttribute("aria-valuenow", String(n));
    progressBar.firstChild.style.width = `${totalSteps ? Math.round((n / totalSteps) * 100) : 0}%`;
  };

  const copyText = async (text, okMsg) => {
    try { await navigator.clipboard.writeText(text); toast(okMsg, "ok"); return true; } catch { return false; }
  };
  const shareUrl = `${location.origin}/g/${slug}`;
  const toolbar = h("div", { class: "toolbar" },
    h("button", { class: "btn", type: "button", onclick: async () => { if (!(await copyText(shareUrl, "Link copied"))) toast(shareUrl); } }, icon("link", "i-sm"), "Copy link"),
    h("button", { class: "btn", type: "button", onclick: async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 10000);
        const res = await fetch(`/g/${slug}.md`, { signal: ctrl.signal }).finally(() => clearTimeout(t));
        if (!res.ok) throw new Error(String(res.status));
        if (!(await copyText(await res.text(), "Markdown copied: paste it into a ticket, PR or agent"))) toast("Your browser blocked clipboard access. Use Download instead.", "warn");
      } catch { toast(navigator.onLine === false ? "You’re offline. Try again when you reconnect." : "Couldn’t fetch the Markdown. Try again.", "warn"); } finally { btn.disabled = false; }
    } }, icon("copy", "i-sm"), "Copy as Markdown"),
    h("a", { class: "btn", href: `/g/${slug}.md`, target: "_blank", rel: "noopener", download: `${slug}-oauth-guide.md` }, icon("download", "i-sm"), "Download .md"),
    h("button", { class: "btn", type: "button", onclick: () => window.print() }, icon("printer", "i-sm"), "Print / PDF"),
    h("a", { class: "btn", href: `/new?q=${encodeURIComponent(g.app.name)}&force=1` }, icon("refresh", "i-sm"), "Re-research"));

  const phases = g.phases.map((p, pi) => h("section", { class: "phase" },
    h("div", { class: "phase-head" }, h("span", { class: "phase-num", "aria-hidden": "true" }, String(pi + 1)), h("div", {}, h("h3", {}, p.name), h("p", { class: "muted small" }, p.goal))),
    h("ol", { class: "steps" }, ...p.steps.map((s) => {
      const key = `${p.id}:${s.id}`;
      const li = h("li", { class: `step${done.has(key) ? " done" : ""}` });
      const id = `step-${p.id}-${s.id}`;
      const box = h("input", { type: "checkbox", id, checked: done.has(key) || null, onchange: () => {
        if (box.checked) done.add(key); else done.delete(key);
        li.classList.toggle("done", box.checked);
        store.set(progressKey, [...done]); updateProgress();
      } });
      const [ownerIcon, ownerLabel] = OWNER[s.owner] || ["user", s.owner];
      li.append(box, h("div", {},
        h("label", { class: "step-title", for: id }, s.title),
        h("div", { class: "step-detail" }, s.detail),
        h("div", { class: "row small step-meta" },
          h("span", { class: `owner owner-${s.owner}` }, icon(ownerIcon, "i-xs"), ownerLabel),
          h("span", { class: "muted" }, s.effort),
          s.url ? ext(s.url, `Open ${hostOf(s.url)}`) : null,
          refBadges(s.claim_ids))));
      return li;
    }))));
  updateProgress();

  const ev = { tested: 0, sourced: 0, uncertain: 0 };
  g.claims.forEach((c) => ev[c.status]++);
  const generated = g.meta?.origin === "generated";
  const sections = [
    ["steps", "Steps"], g.requirements?.length && ["requirements", "Requirements"], g.scopes?.tiers?.length && ["scopes", "Scopes"],
    g.nuances?.length && ["nuances", "Nuances"], g.blockers?.length && ["troubleshooting", "If you get stuck"], ["agent", "Agent vs you"], ["evidence", "Evidence"],
  ].filter(Boolean);

  show(
    h("nav", { class: "crumbs small", "aria-label": "Breadcrumb" }, h("a", { href: "/" }, icon("back", "i-xs"), "Library"), h("span", { "aria-hidden": "true" }, " / "), h("span", { "aria-current": "page" }, g.app.name)),
    data.__offline ? h("div", { class: "callout warn" }, icon("offline", "i-sm"), " You’re viewing a copy saved on this device because the network is unavailable or slow. It may be out of date.") : null,
    recheckNotice(data.recheck),
    h("header", { class: "guide-head" },
      brandMark(g.app.name, data.logo),
      h("div", { class: "guide-title" }, h("h1", {}, `${g.app.name}: OAuth app setup and approval`),
        h("p", { class: "meta-line small muted" }, ...[
          g.app.website ? ext(g.app.website, hostOf(g.app.website)) : null,
          g.app.category || null,
          `version ${data.version}`,
          `verified ${dateLabel(g.meta?.last_verified)}`,
          generated ? "generated live by agents" : "curated and spot-checked",
        ].filter(Boolean).flatMap((x, i) => (i ? [h("span", { class: "sep", "aria-hidden": "true" }, " · "), x] : [x])))),
      levelBadge(g.difficulty.level, g.difficulty.score)),
    h("p", { class: "lede" }, g.summary),
    toolbar,
    h("div", { class: "glance" },
      stat("spark", "Difficulty", LEVEL[g.difficulty.level], g.difficulty.rationale, meter(g.difficulty.level, g.difficulty.score)),
      stat("clock", "Your hands-on time", range(g.time.hands_on.min_hours, g.time.hands_on.max_hours, "hours"), g.time.hands_on.note),
      stat("hourglass", "Waiting on the provider", waitLabel(g.time.approval_wait.min_days, g.time.approval_wait.max_days), g.time.approval_wait.note),
      stat("shield", "Approval gate", GATE[g.gate.type] || g.gate.type, `${g.gate.description}${g.gate.needed_when ? ` Needed when: ${g.gate.needed_when}` : ""}`)),
    h("div", { class: "callout" }, h("strong", {}, "Total to production: "), g.time.total_to_production),
    h("div", { class: `callout${g.managed_option.available === "yes" ? " ok" : " warn"}` },
      h("strong", {}, g.managed_option.available === "yes" ? "You can start without your own app. " : g.managed_option.available === "no" ? "You need your own app. " : "Shared/managed app availability unknown. "),
      g.managed_option.note),
    h("div", { class: "row small muted gap-sm" }, "Evidence in this guide:", evBadge("tested", `${ev.tested} tested`), evBadge("sourced", `${ev.sourced} sourced`), evBadge("uncertain", `${ev.uncertain} uncertain`),
      h("a", { href: "#evidence" }, "See every claim")),
    h("nav", { class: "toc", "aria-label": "On this page" }, h("span", { class: "small muted" }, "On this page:"), ...sections.map(([id, label]) => h("a", { href: `#${id}`, class: "toc-link" }, label))),

    h("h2", { id: "steps" }, "Step-by-step path"),
    h("div", { class: "progress-row" }, progressBar, progressText),
    ...phases,

    g.requirements?.length ? [h("h2", { id: "requirements" }, "Requirements"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Requirement"), h("th", { scope: "col" }, "Needed for"), h("th", { scope: "col" }, "Detail"))),
      h("tbody", {}, ...g.requirements.map((r) => h("tr", {}, h("td", {}, h("strong", {}, r.item)), h("td", {}, h("span", { class: "pill" }, r.required_for)), h("td", {}, r.detail, " ", refBadges(r.claim_ids)))))))] : null,

    g.scopes?.tiers?.length ? [h("h2", { id: "scopes" }, "Scopes and what they trigger"), h("p", {}, g.scopes.notes), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Tier"), h("th", { scope: "col" }, "Examples"), h("th", { scope: "col" }, "Review impact"))),
      h("tbody", {}, ...g.scopes.tiers.map((t) => h("tr", {}, h("td", {}, h("strong", {}, t.tier)), h("td", {}, ...t.examples.map((x, i) => [i ? ", " : "", h("code", {}, x)])), h("td", {}, t.review_impact))))))] : null,

    g.nuances?.length ? [h("h2", { id: "nuances" }, "Nuances that change your plan"), ...g.nuances.map((n) => h("details", {}, h("summary", {}, n.title), h("p", {}, n.detail, " ", refBadges(n.claim_ids))))] : null,

    g.blockers?.length ? [h("h2", { id: "troubleshooting" }, "If you get stuck"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Symptom"), h("th", { scope: "col" }, "Likely cause"), h("th", { scope: "col" }, "What to do"))),
      h("tbody", {}, ...g.blockers.map((b) => h("tr", {}, h("td", {}, b.symptom), h("td", {}, b.cause), h("td", {}, b.fix, " ", refBadges(b.claim_ids)))))))] : null,

    h("h2", { id: "agent" }, "What an agent can do for you, and where you take over"),
    h("div", { class: "two" },
      h("div", { class: "card split agent" }, h("h3", { class: "mt0" }, icon("bot", "i-sm"), "An agent can"), h("ul", { class: "ticks" }, ...g.agent_assist.can_do.map((x) => h("li", {}, x)))),
      h("div", { class: "card split you" }, h("h3", { class: "mt0" }, icon("user", "i-sm"), "You must"), h("ul", { class: "ticks" }, ...g.agent_assist.you_must.map((x) => h("li", {}, x))))),
    ...(g.agent_assist.drafts || []).map((d) => h("details", {}, h("summary", {}, `Agent-prepared draft: ${d.title}`),
      h("pre", { class: "draft" }, d.content),
      h("button", { class: "btn btn-sm", type: "button", onclick: async () => { if (!(await copyText(d.content, "Draft copied"))) toast("Your browser blocked clipboard access. Select the text and copy it.", "warn"); } }, icon("copy", "i-sm"), "Copy draft"))),

    h("h2", { id: "evidence" }, "Evidence: what we tested, what sources say, what’s uncertain"),
    h("p", { class: "muted small" }, "Tested = a live HTTP check an agent ran (it proves endpoints and links work, not policy). Sourced = stated in a page the research agent retrieved. Uncertain = inferred, community-only, conflicting or an estimate."),
    h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Claim"), h("th", { scope: "col" }, "Status"), h("th", { scope: "col" }, "Sources"), h("th", { scope: "col" }, "Note"))),
      h("tbody", {}, ...g.claims.map((c) => h("tr", { id: `claim-${c.id}` },
        h("td", {}, h("code", {}, c.id), " ", c.text), h("td", {}, evBadge(c.status)),
        h("td", {}, ...c.source_ids.map((id) => sources.get(id)).filter(Boolean).map((s, i) => [i ? " " : "", s.kind === "probe" ? h("span", { title: s.url }, `${s.id} (live check)`) : ext(s.url, `${s.id} · ${hostOf(s.url)}`)])),
        h("td", { class: "small muted" }, c.note || "")))))),

    g.probes?.length ? [h("h3", {}, "Live checks run by the Prober agent"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Check"), h("th", { scope: "col" }, "Target"), h("th", { scope: "col" }, "Result"), h("th", { scope: "col" }, "When"))),
      h("tbody", {}, ...g.probes.map((p) => h("tr", {}, h("td", {}, h("code", {}, p.check)), h("td", { class: "break" }, p.target), h("td", {}, h("span", { class: `ev ev-${p.outcome === "pass" ? "tested" : p.outcome === "fail" ? "uncertain" : "sourced"}` }, p.outcome), " ", p.result), h("td", { class: "small muted" }, (p.at || "").slice(0, 16).replace("T", " ")))))))] : null,

    g.oauth_metadata ? h("details", {}, h("summary", {}, "OAuth metadata the Prober found"), h("pre", { class: "draft" }, JSON.stringify(g.oauth_metadata, null, 2))) : null,

    h("h3", {}, "Sources"),
    h("ul", { class: "plain small sources" }, ...g.sources.filter((s) => s.kind !== "probe").map((s) => h("li", {}, h("code", {}, s.id), " ", ext(s.url, s.title), h("span", { class: "muted" }, ` · ${s.kind.replace(/_/g, " ")}${s.retrieved_at ? ` · retrieved ${s.retrieved_at}` : ""}`)))),

    (g.review?.open_issues?.length || g.open_questions?.length) ? h("div", { class: "callout warn" },
      h("strong", {}, "Open questions and Checker notes"),
      h("ul", { class: "plain small" }, ...(g.open_questions || []).map((q) => h("li", {}, q)), ...(g.review?.open_issues || []).map((i) => h("li", {}, `(${i.severity}) ${i.problem}`)))) : null,
    g.review?.summary ? h("p", { class: "small muted" }, `Checker verdict: ${g.review.verdict}. ${g.review.summary}`) : null,

    feedbackBox(slug),

    data.versions?.length > 1 ? h("p", { class: "small muted" }, "Versions: ", ...data.versions.map((v, i) => [i ? " · " : "", h("a", { href: `/g/${slug}?version=${v.version}` }, `v${v.version} (${v.origin}, ${dateLabel(v.created_at)})`)])) : null,
  );
  if (location.hash && decode(location.hash.slice(1))) document.getElementById(decode(location.hash.slice(1)))?.scrollIntoView();
}

/** "Needs re-check" (N1/N2): shown while the guide has an open re-check item. */
const RECHECK_REASON = {
  probe_changed: "our weekly live checks found that an endpoint or link behaves differently than when this guide was verified",
  feedback: "readers reported that something in it is wrong or out of date",
};
function recheckNotice(r) {
  const reasons = (r?.reasons || []).map((k) => RECHECK_REASON[k]).filter(Boolean);
  if (!reasons.length) return null;
  return h("div", { class: "callout warn recheck", role: "note" },
    icon("alert", "i-sm"), " ", h("strong", {}, "Needs re-check. "),
    `Since ${dateLabel(r.since)}, ${reasons.join(", and ")}. It’s queued for re-research; until then, confirm the affected steps with the provider.`);
}

function feedbackBox(slug) {
  const sentKey = `feedback:${slug}`;
  const already = store.get(sentKey, null);
  const box = h("div", { class: "card feedback mt" }, h("strong", {}, "Was this guide right for you?"));
  const row = h("div", { class: "row gap-sm" });
  const labels = { helpful: "Helpful", outdated: "Outdated", wrong: "Something’s wrong", missing: "Missing info" };
  for (const kind of Object.keys(labels)) {
    row.append(h("button", { class: "btn btn-sm", type: "button", "aria-pressed": String(already === kind), disabled: already ? true : null, onclick: async (e) => {
      const btn = e.currentTarget;
      if (navigator.onLine === false) return toast("You’re offline. Send feedback when you reconnect.", "warn");
      row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      try {
        const res = await api(`/api/guides/${encodeURIComponent(slug)}/feedback`, { method: "POST", body: JSON.stringify({ kind }), retries: 2 });
        store.set(sentKey, kind);
        btn.setAttribute("aria-pressed", "true");
        toast(res?.queued ? "Thanks: this guide is now queued for a re-check" : "Thanks: feedback recorded", "ok");
        if (res?.queued) {
          state.guides.clear(); state.library = null; state.fresh.add(slug);
          render({ quiet: true }); // shows the "Needs re-check" notice without moving the page
        }
      } catch (err) {
        row.querySelectorAll("button").forEach((b) => { b.disabled = false; });
        toast(err.message, "warn");
      }
    } }, labels[kind]));
  }
  box.append(row);
  if (already) box.append(h("p", { class: "small muted" }, "Thanks, you’ve already sent feedback on this guide."));
  return box;
}

// ---------- Live generation ----------
async function viewNew(show) {
  document.title = "Generate a guide — OAuth Atlas";
  const cfg = await config();
  const params = new URLSearchParams(location.search);
  const input = h("input", { type: "text", id: "gen-q", placeholder: "App name or website, e.g. Airtable or airtable.com", "aria-label": "App name or website", value: params.get("q") || "", maxlength: cfg.maxQueryLength || 120, autocomplete: "off", spellcheck: "false", required: true });
  const force = params.get("force") === "1";
  const btn = h("button", { class: "btn btn-primary", type: "submit" }, icon("spark", "i-sm"), "Research and write the guide");
  const out = h("div", { class: "run-out" });
  let tsWidget = null;
  const enabled = cfg.generation?.enabled;
  const reason = cfg.generation?.reason;

  const form = h("form", { class: "search", onsubmit: (e) => { e.preventDefault(); start(); } }, h("span", { class: "search-icon" }, icon("search")), input, btn);
  const stepsList = [["Research", "Reads the provider’s docs, policies and forums"], ["Probe", "Runs live checks against its OAuth endpoints"], ["Write", "Drafts the guide (maker)"], ["Evidence gate", "Removes unsupported claims, in code"], ["Check", "An independent reviewer (checker)"], ["Publish", "Versioned and shareable"]];
  show(
    h("section", { class: "hero" },
      h("p", { class: "eyebrow" }, "Live, multi-agent research"),
      h("h1", {}, "Generate a guide for any app"),
      h("p", { class: "lede" }, "Agents research the provider, test its OAuth endpoints and write a guide. An independent checker reviews it before it’s published. You’ll see each step as it happens."),
      enabled ? null : h("div", { class: "callout warn" }, icon("alert", "i-sm"), " ",
        reason === "not_configured" ? "Live generation isn’t configured on this deployment yet (no model API key). The library still works."
          : reason === "unreachable" ? "We couldn’t reach the server to check whether generation is available. Check your connection and reload."
            : "Live generation is switched off right now. The library still works."),
      form,
      h("p", { class: "hint" }, `Takes about 2–4 minutes. ${cfg.generation?.perVisitorPerDay ? `Limit: ${cfg.generation.perVisitorPerDay} new guide${cfg.generation.perVisitorPerDay === 1 ? "" : "s"} per visitor per day. ` : ""}Existing guides open instantly${force ? "; this run will re-research and publish a new version" : ""}.`)),
    h("ol", { class: "pipeline" }, ...stepsList.map(([t, d], i) => h("li", {}, h("span", { class: "pipe-num" }, String(i + 1)), h("div", {}, h("strong", {}, t), h("span", { class: "small muted" }, d))))),
    out);
  if (!enabled) btn.disabled = true;
  if (enabled && cfg.generation.turnstileSiteKey) {
    tsWidget = await mountTurnstile(form, cfg.generation.turnstileSiteKey);
    if (!tsWidget) out.replaceChildren(h("div", { class: "callout warn" }, "The human check couldn’t load. A content blocker or a network filter may be stopping challenges.cloudflare.com. Allow it and reload to generate a guide."));
  }
  // Start straight away only when this visitor asked for it inside the app (search box, "Generate"
  // buttons). A pasted or cross-site link to /new?q=… just fills in the form, so nobody can make a
  // visitor's browser spend their daily run (and our model budget) by sending them a link.
  const autostart = history.state?.autostart === true;
  if (autostart) history.replaceState({}, "", location.pathname + location.search); // a reload doesn't start again
  if (enabled && autostart && params.get("q") && !cfg.generation.turnstileSiteKey) start();

  async function start() {
    const query = input.value.trim();
    if (!query) { input.focus(); return; }
    if (navigator.onLine === false) { out.replaceChildren(h("div", { class: "callout warn" }, icon("offline", "i-sm"), " You’re offline. Generating a guide needs a connection.")); return; }
    btn.disabled = true;
    const timeline = h("ol", { class: "timeline", "aria-label": "Agent progress" });
    const statusLine = h("p", { class: "run-status", role: "status" }, h("span", { class: "spinner", "aria-hidden": "true" }), "Starting…");
    out.replaceChildren(statusLine, timeline);
    const rows = new Map();
    const t0 = Date.now();
    let runId = null;
    let finished = false;
    const setLive = (text) => { statusLine.dataset.live = text; };
    const tick = setInterval(() => {
      if (statusLine.dataset.live) statusLine.replaceChildren(h("span", { class: "spinner", "aria-hidden": "true" }), `${statusLine.dataset.live} · ${Math.round((Date.now() - t0) / 1000)}s`);
    }, 1000);

    const fail = (message, { retryable = false, refunded = false } = {}) => {
      finished = true;
      delete statusLine.dataset.live;
      statusLine.className = "run-status failed";
      statusLine.replaceChildren(h("span", {},
        icon("alert", "i-sm"), " ",
        h("span", { class: "error" }, message),
        refunded ? h("span", { class: "muted" }, " This didn’t count toward your daily limit.") : null,
        " ",
        retryable ? h("button", { class: "btn btn-sm", type: "button", onclick: () => start() }, icon("refresh", "i-sm"), "Try again") : null,
        runId ? [" ", h("a", { href: `/runs/${runId}` }, "View run log")] : null));
    };
    const succeed = (slug) => { finished = true; state.library = null; state.guides.clear(); toast("Guide published", "ok"); navigate(`/g/${slug}`, true); };
    const onEvent = (event, data) => {
      if (event === "run") { runId = data.run_id; setLive(`Agents are working · run ${data.run_id.slice(4, 12)}`); }
      if (event === "step") upsertStep(timeline, rows, data);
      if (event === "done") succeed(data.slug);
      if (event === "error") fail(`The agents couldn’t finish: ${data.message}`, data);
    };

    // Until the server answers, a stalled connection must not hang the page: abort after 30 s.
    const ctrl = new AbortController();
    const headerTimer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ query, force, turnstileToken: tsWidget?.token() || undefined }),
      });
      clearTimeout(headerTimer);
      runId = res.headers.get("x-run-id") || runId;
      const type = res.headers.get("content-type") || "";
      if (type.includes("application/json") || !res.ok) {
        const data = type.includes("json") ? await res.json().catch(() => ({})) : {};
        if (data.cached) { finished = true; navigate(`/g/${data.slug}`); return; }
        const { message } = classifyStatus(res.status, data);
        const retryAfter = Number(res.headers.get("retry-after")) || 0;
        if (res.status >= 500) report("api", { message: `POST /api/generate: ${message}`, status: res.status, code: data?.error?.code, trace: res.headers.get("x-trace-id") || undefined });
        return fail(message, { retryable: res.status >= 500 || (res.status === 429 && retryAfter > 0 && retryAfter <= 120) });
      }
      if (!res.body) return fail("Your browser can’t stream live progress. Follow the run log instead.", {});
      setLive("Agents are working");
      await readSse(res.body, onEvent, { idleMs: 45000 });
    } catch (e) {
      // Stream dropped (flaky network, sleep, proxy timeout) or the server never answered.
      if (runId) report("stream", { message: `stream dropped: ${e?.message || e}`, code: "stream" });
    } finally {
      clearTimeout(headerTimer);
      if (!finished && runId) await pollRun(runId, statusLine, timeline, rows, { succeed, fail, setLive });
      else if (!finished) fail(navigator.onLine === false ? "You went offline before the run started. Reconnect and try again." : "The server didn’t respond in time, so the run may not have started. Check your connection and try again.", { retryable: true });
      clearInterval(tick);
      btn.disabled = false;
      tsWidget?.reset();
    }
  }
}

/** After a dropped stream, follow the run through GET /api/runs/:id until it finishes. */
async function pollRun(runId, statusLine, timeline, rows, { succeed, fail, setLive }) {
  setLive("Connection interrupted, checking on the agents");
  let misses = 0;
  for (let i = 0; i < 60; i++) {
    await sleep(i < 5 ? 3000 : 6000);
    if (navigator.onLine === false) { setLive("Offline, waiting to reconnect"); continue; }
    let run;
    try { run = await api(`/api/runs/${runId}`, { timeoutMs: 10000, retries: 1 }); misses = 0; } catch (e) {
      if (e.status === 404) return fail("This run couldn’t be found. Please try again.", { retryable: true });
      if (++misses >= 3) setLive("Still trying to reach the server");
      continue;
    }
    setLive("Agents are working");
    for (const s of run.steps || []) if (s.seq > Number(timeline.dataset.lastSeq || 0)) upsertStep(timeline, rows, s);
    if (run.status === "succeeded" && run.result_slug) return succeed(run.result_slug);
    if (run.status === "failed") return fail(`The agents couldn’t finish: ${run.error_message || run.error_code}`, { retryable: true });
    if (run.status === "abandoned") return fail("The run stopped when the connection dropped. Please try again.", { retryable: true });
  }
  fail("Still waiting on this run. Open the run log to check later.", {});
}

function upsertStep(timeline, rows, s) {
  if (s.seq) timeline.dataset.lastSeq = String(Math.max(Number(timeline.dataset.lastSeq || 0), s.seq));
  const key = `${s.agent}:${s.phase}:${s.message.startsWith("Revising") ? s.seq : ""}`;
  let row = [...rows.entries()].reverse().find(([k, r]) => k.startsWith(`${s.agent}:${s.phase}:`) && r.dataset.status === "started")?.[1];
  if (!row || s.status === "started") {
    row = h("li", { class: "tl" });
    rows.set(`${key}${s.seq}`, row);
    timeline.append(row);
  }
  row.dataset.status = s.status;
  row.className = `tl ${s.status}`;
  const dot = h("span", { class: "dot", "aria-hidden": "true" }, s.status === "started" ? h("span", { class: "spinner" }) : icon(s.status === "done" ? "check" : "alert", "i-xs"));
  const detail = s.detail?.issues?.length ? h("ul", { class: "plain small" }, ...s.detail.issues.slice(0, 5).map((i) => h("li", {}, `(${i.severity}) ${i.problem}`))) : null;
  const changes = s.detail?.changes?.length ? h("ul", { class: "plain small muted" }, ...s.detail.changes.slice(0, 5).map((c) => h("li", {}, c))) : null;
  row.replaceChildren(dot,
    h("div", {}, h("div", { class: "who" }, `${s.agent} · ${s.phase.replace(/_/g, " ")}`), h("div", {}, s.message), detail, changes),
    h("span", { class: "dur" }, s.duration_ms != null ? `${(s.duration_ms / 1000).toFixed(1)}s` : ""));
}

/** Minimal SSE reader over a fetch body. Throws if nothing (not even a heartbeat) arrives for idleMs. */
async function readSse(body, onEvent, { idleMs = 45000 } = {}) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    let timer;
    const idle = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("stream idle")), idleMs); });
    let chunk;
    try { chunk = await Promise.race([reader.read(), idle]); }
    catch (e) { reader.cancel().catch(() => {}); throw e; }
    finally { clearTimeout(timer); }
    const { value, done } = chunk;
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message", data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      if (data) { try { onEvent(event, JSON.parse(data)); } catch { /* ignore malformed */ } }
    }
  }
}

function mountTurnstile(form, siteKey) {
  return new Promise((resolve) => {
    const box = h("div", { class: "mt" });
    form.after(box);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    const giveUp = setTimeout(() => resolve(null), 15000);
    s.onload = () => {
      clearTimeout(giveUp);
      try {
        const id = window.turnstile.render(box, { sitekey: siteKey });
        resolve({ token: () => window.turnstile.getResponse(id), reset: () => window.turnstile.reset(id) });
      } catch { resolve(null); }
    };
    s.onerror = () => { clearTimeout(giveUp); resolve(null); };
    document.head.append(s);
  });
}

// ---------- Run log ----------
async function viewRun(id, show) {
  const run = await api(`/api/runs/${encodeURIComponent(id)}`);
  document.title = `Run ${id} — OAuth Atlas`;
  const timeline = h("ol", { class: "timeline" });
  const rows = new Map();
  run.steps.forEach((s) => upsertStep(timeline, rows, s));
  const statusClass = { succeeded: "lvl-easy", failed: "lvl-very_hard", running: "lvl-moderate", abandoned: "lvl-hard" }[run.status] || "";
  show(h("nav", { class: "crumbs small", "aria-label": "Breadcrumb" }, h("a", { href: "/new" }, icon("back", "i-xs"), "Generate")),
    h("h1", {}, `Agent run for “${run.target_slug}”`),
    h("p", { class: "row small muted gap-sm" }, h("span", { class: `badge ${statusClass}` }, run.status), run.error_message ? h("span", { class: "error" }, run.error_message) : null,
      `${(run.tokens_input + run.tokens_output).toLocaleString()} tokens · ${run.web_searches} searches · ${run.web_fetches} fetches`),
    h("p", { class: "small muted" }, "Trace: ", h("code", {}, run.trace_id)),
    run.result_slug ? h("p", {}, h("a", { class: "btn btn-primary", href: `/g/${run.result_slug}` }, "Open the guide", icon("arrow", "i-sm"))) : null,
    run.status === "running" ? h("p", { class: "muted small", role: "status" }, h("span", { class: "spinner", "aria-hidden": "true" }), " Still running. This page refreshes every few seconds.") : null,
    timeline);
  if (run.status === "running") {
    setTimeout(() => { if (location.pathname === `/runs/${id}`) render({ quiet: true }); }, 5000);
  }
}

// ---------- About ----------
function viewAbout(show) {
  document.title = "How it works — OAuth Atlas";
  const li = (t, d) => h("li", {}, h("strong", {}, t), " — ", d);
  show(
    h("section", { class: "hero" },
      h("p", { class: "eyebrow" }, "Method and limits"),
      h("h1", {}, "How OAuth Atlas works"),
      h("p", { class: "lede" }, "Before your users can connect an app to your agent, you need an OAuth app registered with that provider. Sometimes that takes ten minutes; sometimes it means a security assessment and weeks of waiting. OAuth Atlas tells you which before you commit.")),
    h("h2", {}, "The agent pipeline"),
    h("ol", { class: "prose-list" },
      li("Researcher", "an LLM agent with web search and fetch. It reads the provider’s docs, policy pages and developer forums, and returns findings, each with a URL and a quote."),
      li("Grounding check (code)", "marks a finding as grounded only if the agent actually retrieved that URL in this run."),
      li("Prober (code, no LLM)", "runs live HTTP checks: OAuth/OIDC discovery documents, the authorize endpoint with a deliberately invalid client, and every cited console and doc link."),
      li("Writer (maker)", "turns evidence into a guide with a fixed structure. Every fact that matters is a claim, labelled tested, sourced or uncertain."),
      li("Evidence gate (code)", "validates the structure, removes links no agent retrieved, and downgrades any claim its sources don’t support."),
      li("Checker", "an independent LLM review of the draft against the evidence. It can only lower a claim’s status, never raise it, and it can send the draft back for one revision."),
      li("Publish", "each guide is versioned, so regenerating keeps history.")),
    h("h2", {}, "What agents can and can’t test"),
    h("p", {}, "Agents can prove a provider’s OAuth endpoints exist and behave, and that the links work. They can draft review submissions, scope justifications and reviewer instructions. They can’t create developer accounts, accept terms, verify a domain, pay for a plan or submit for review. Those need your identity, so every guide marks those steps “You”."),
    h("h2", {}, "Reading the evidence labels"),
    h("ul", { class: "prose-list" }, h("li", {}, evBadge("tested"), " a live check showed it."), h("li", {}, evBadge("sourced"), " a retrieved page states it. Official sources are preferred, and community sources are labelled."), h("li", {}, evBadge("uncertain"), " inferred, community-only, conflicting or an estimate. Review timelines are often in this group because providers rarely publish SLAs.")),
    h("h2", {}, "Limits"),
    h("ul", { class: "prose-list" }, h("li", {}, "Provider policies change. Check the “verified” date and re-research when it matters."), h("li", {}, "Time estimates are ranges drawn from official statements and developer reports, not guarantees."), h("li", {}, "Agent-generated guides haven’t been reviewed by a person. Curated guides were spot-checked against sources. See the repository’s docs/engineering/VERIFICATION.md.")),
  );
}

// Footer: the semantic version only (v1.4.0), linking to the release notes. The commit stays out of
// sight but in the tooltip and /api/health, so a report can still be matched to an exact build.
config().then((cfg) => {
  const el = document.getElementById("build");
  const version = /^\d+\.\d+\.\d+$/.test(cfg.build?.version || "") ? `v${cfg.build.version}` : null;
  if (el && version) el.textContent = version;
  const notes = safeHref(cfg.links?.releaseNotes || "");
  if (el && notes) {
    el.setAttribute("href", notes);
    el.setAttribute("title", `Release notes for ${version || "this version"}${cfg.build?.commit && cfg.build.commit !== "dev" ? ` (build ${cfg.build.commit})` : ""}`);
    if (/^https:/.test(notes)) { el.removeAttribute("data-nav"); el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
  }
});
const year = document.getElementById("year");
if (year) year.textContent = String(new Date().getFullYear());
render();
