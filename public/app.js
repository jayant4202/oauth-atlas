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
// `page` is aborted when the view changes, which removes that view's own listeners and observers.
const state = { config: null, library: null, guides: new Map(), fresh: new Set(), page: new AbortController(), at: "", scroll: new Map(), left: new Map(), waiting: false };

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
  ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "ext" }, text || hostOf(url), icon("external", "sm"), h("span", { class: "sr" }, " (opens in a new tab)"))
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
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } /* private mode or full */ },
  /** Whether this browser keeps anything at all. */
  works() { try { localStorage.setItem("oa-test", "1"); localStorage.removeItem("oa-test"); return true; } catch { return false; } },
};

/** Says something to screen readers without moving the visitor. */
const say = (text) => { document.getElementById("say").textContent = text; };

const SVGNS = "http://www.w3.org/2000/svg";
function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  el.append(...kids.flat(Infinity));
  return el;
}

// ---------- icons (one path each, stroked, on a 24px grid) ----------
const ICONS = {
  search: "M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15.5 15.5L20 20",
  dark: "M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z",
  light: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1 1M17.400 17.400l1 1M5.600 18.400l1-1M17.400 6.600l1-1",
  system: "M4 5h16v11H4zM9 20h6",
  menu: "M4 8h16M4 16h16",
  close: "M6 6l12 12M18 6L6 18",
  you: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 4-6 8-6s8 2 8 6",
  agent: "M5 9h14v10H5zM12 5v4M9 13v2M15 13v2",
  provider: "M5 21V4h10v17M15 9h4v12M3 21h18M8 8h4M8 12h4M8 16h4",
  tested: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  sourced: "M6 3h9l4 4v14H6zM9 11h7M9 15h7",
  uncertain: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 16.500v.2",
  down: "M6 9l6 6 6-6",
  share: "M12 15V4M8 8l4-4 4 4M5 12v8h14v-8",
  check: "M5 12l5 5 9-10",
  alert: "M12 4l9 16H3zM12 10v4M12 17v.2",
  offline: "M3 3l18 18M8.500 16.500a5 5 0 0 1 7 0M5 12.900a10 10 0 0 1 4.200-2.600M17.500 10.400A10 10 0 0 1 19 12.900M12 20h.01",
  external: "M14 4h6v6M20 4l-9 9M18 14v5H5V6h5",
};
const icon = (name, cls = "") => svg("svg", { class: `icon ${cls}`.trim(), viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" }, svg("path", { d: ICONS[name] }));

// ---------- words (one name per idea, used on every page) ----------
const LEVEL = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
const LEVELS = Object.keys(LEVEL);
const GATE = {
  self_serve: ["No provider review", "The provider doesn’t review your OAuth app."],
  optional_review: ["Review not always needed", "You can start without one."],
  required_review: ["Provider review", "The provider must approve your OAuth app before outside users can connect."],
  security_assessment: ["Review and security assessment", "The provider reviews you, then an independent assessor tests your security."],
  partner_approval: ["Partner approval", "The provider decides who gets access to the API."],
};
const GATES = Object.keys(GATE);
const gateName = (t) => GATE[t]?.[0] || String(t).replace(/_/g, " ");
const OWNER = { you: "You", agent: "An AI agent can do this", provider: "The provider" };
const EV = {
  tested: ["Tested", "An automated check got this result from the provider’s own site."],
  sourced: ["Sourced", "A page we retrieved says this."],
  uncertain: ["Uncertain", "Inferred, disputed or estimated. Confirm it with the provider first."],
};
const FOR = { development: "Needed to develop", production: "Needed for production", listing: "Needed to be listed" };
const START = { yes: "Yes", no: "No", unknown: "Not known" };

const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const hours = (x) => (x < 1 ? `${Math.round(x * 60)} min` : count(Number(x.toFixed(1)), "hour"));
const days = (d) => (d >= 30 && d % 30 === 0 ? count(d / 30, "month") : d >= 14 ? count(Math.round(d / 7), "week") : count(d, "day"));
/** "4 to 40 hours", "15 min to 2 hours", or one value when both ends are the same. */
function between(a, b, unit) {
  const [x, y] = [unit(a), unit(b)];
  if (x === y) return y;
  const same = x.split(" ")[1].replace(/s$/, "") === y.split(" ")[1].replace(/s$/, "");
  return `${same ? x.split(" ")[0] : x} to ${y}`;
}
const yourTime = (min, max) => (!max ? "None" : min ? between(min, max, hours) : `Up to ${hours(max)}`);
const theirWait = (min, max) => (!max ? "None" : min ? between(min, max, days) : `Up to ${days(max)}`);
/** Ranges are estimates, and the guide says so next to each one. */
const about = (range) => (/^\d/.test(range) ? `About ${range}` : range);
function dateLabel(iso) {
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? String(iso || "") : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
const elapsed = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
/** Web addresses inside prose are set in code type and may wrap anywhere. */
const prose = (t) => String(t ?? "").split(/(https?:\/\/[^\s,;)]+)/).map((x, i) => (i % 2 ? h("code", {}, x) : x));

// ---------- shared pieces ----------
const notice = (ic, ...kids) => h("div", { class: "notice", role: "note" }, icon(ic), h("div", {}, ...kids));
/** One dot per level, so the dots always agree with the word beside them. */
const pips = (level) => { const n = LEVELS.indexOf(level) + 1; return h("span", { class: "pips", role: "img", "aria-label": `${n} of ${LEVELS.length}` }, LEVELS.map((_, i) => h("i", { class: i < n ? "on" : "" }))); };
const evLabel = (status) => h("span", { class: "ev" }, icon(status), EV[status]?.[0] || status);
const legend = () => h("dl", { class: "legend" }, Object.keys(EV).map((k) => h("div", {}, h("dt", {}, evLabel(k)), h("dd", {}, EV[k][1]))));
const monogram = (name, cls = "") => h("span", { class: `mono ${cls}`.trim(), "aria-hidden": "true" }, String(name).replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?");
/** Logo URLs come from the API but are only used if they point at this site's bundled, hashed logos. */
const safeLogo = (u) => (typeof u === "string" && /^\/logos\/[a-z0-9-]{1,60}\.svg(\?v=[\w-]{10})?$/.test(u) ? u : null);
/** The provider's logo on a neutral tile, or its monogram when there is no logo (or it fails to load). */
function brandMark(name, logo, cls = "") {
  const src = safeLogo(logo);
  if (!src) return monogram(name, cls);
  const img = h("img", { src, alt: "", width: "28", height: "28", decoding: "async" });
  const tile = h("span", { class: `logo-tile ${cls}`.trim(), "aria-hidden": "true" }, img);
  img.addEventListener("error", () => tile.replaceWith(monogram(name, cls)), { once: true });
  return tile;
}

/** The gate, drawn from the guide's own gate type: raised, half raised, down, two barriers, or closed. */
function gate(type) {
  const line = (d, cls) => svg("path", { d, class: cls });
  const post = (x) => line(`M${x} 60V26`, "post");
  const booth = (x) => [line(`M${x} 60V24h26v36z`, "booth"), line(`M${x + 6} 31h14v11h-14z`, "lamp"), line(`M${x - 4} 23h34`, "roof")];
  const parts = {
    self_serve: [post(56), line("M56 30L76 4", "arm")],
    optional_review: [booth(22), post(62), line("M62 32L112 10", "arm")],
    required_review: [booth(22), post(62), line("M62 34H124", "arm")],
    security_assessment: [booth(6), post(44), line("M44 34H84", "arm"), booth(92), post(128), line("M128 34H158", "arm")],
    partner_approval: [post(34), post(126), line("M34 30H126M34 40H126M34 50H126", "arm"), svg("circle", { cx: 80, cy: 40, r: 9, class: "lock" })],
  }[type] || [];
  return svg("svg", { class: "gate", viewBox: "0 0 160 64", "aria-hidden": "true" }, line("M0 58H160", "road"), parts);
}

// Bars use a stretched (logarithmic) scale, so 15 minutes and 40 hours both stay visible.
const onScale = (v, max) => Math.min(1, Math.log(v + 1) / Math.log(max + 1));
const HOURS = (v) => onScale(v * 4, 160), DAYS = (v) => onScale(v, 90);
/** A range as a stretch of road: solid to the shortest estimate, pale to the longest. */
function bar(min, max, scale, who) {
  const line = (cls, to, from = 0) => svg("path", { class: cls, d: `M${(from * 100).toFixed(1)} 5H${(to * 100).toFixed(1)}` });
  const long = max ? Math.max(0.04, scale(max)) : 0, short = min ? Math.max(0.02, scale(min)) : 0;
  return svg("svg", { class: `track ${who}`, viewBox: "0 0 100 10", preserveAspectRatio: "none", "aria-hidden": "true" },
    line("road", 1, long), long ? line("max", long, short) : [], short ? line("min", short) : []);
}

/** A button that opens a menu: arrow keys, Home, End, Escape, Tab and a tap outside all work. */
function menuButton(btn, box, items, { startAt = () => 0, signal } = {}) {
  const open = (i) => { box.hidden = false; btn.setAttribute("aria-expanded", "true"); (items[i] || items[0]).focus(); };
  const close = (refocus = true) => { if (box.hidden) return; box.hidden = true; btn.setAttribute("aria-expanded", "false"); if (refocus) btn.focus(); };
  btn.addEventListener("click", () => (box.hidden ? open(startAt()) : close()));
  btn.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp" ? items.length - 1 : 0); } });
  box.addEventListener("keydown", (e) => {
    const i = items.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to != null) { e.preventDefault(); items[to].focus(); } else if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "Tab") close(false);
  });
  document.addEventListener("pointerdown", (e) => { if (!box.hidden && !box.parentElement.contains(e.target)) close(false); }, { signal });
  return close;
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

// ---------- colour theme (dark default, light, system) ----------
// /theme.js applies the saved choice before first paint; this is the picker. The choice is stored on
// this device only (localStorage "oa-theme"); nothing is sent to the server.
const THEMES = { dark: "Dark", light: "Light", system: "System" };
const themeNow = () => { const t = document.documentElement.getAttribute("data-theme"); return THEMES[t] ? t : "dark"; };
const osLight = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  const dark = t === "dark" || (t === "system" && !osLight?.matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#111822" : "#f5f8fa"));
}
function themePicker() {
  const btn = document.getElementById("theme-btn");
  const box = document.getElementById("theme-menu");
  if (!btn || !box) return;
  const items = Object.keys(THEMES).map((t) => h("button", { type: "button", role: "menuitemradio", "data-theme-choice": t, tabindex: "-1" }, icon(t), THEMES[t]));
  box.replaceChildren(...items);
  const sync = () => {
    const t = themeNow();
    btn.replaceChildren(icon(t));
    btn.setAttribute("aria-label", `Colour theme: ${THEMES[t]}`);
    items.forEach((it) => it.setAttribute("aria-checked", String(it.dataset.themeChoice === t)));
  };
  const close = menuButton(btn, box, items, { startAt: () => Object.keys(THEMES).indexOf(themeNow()) });
  box.addEventListener("click", (e) => {
    const t = e.target.closest("[data-theme-choice]")?.dataset.themeChoice;
    if (!t) return;
    applyTheme(t);
    try { localStorage.setItem("oa-theme", t); } catch { /* private mode: applies to this page only */ }
    sync();
    close();
  });
  osLight?.addEventListener?.("change", () => { if (themeNow() === "system") applyTheme("system"); });
  // Another tab changed the theme: follow it.
  window.addEventListener("storage", (e) => { if (e.key === "oa-theme" && THEMES[e.newValue]) { applyTheme(e.newValue); sync(); } });
  sync();
}
themePicker();

// ---------- menu on phones ----------
const $nav = document.getElementById("nav"), $burger = document.getElementById("nav-btn");
function toggleNav(open) {
  $nav.classList.toggle("open", open);
  $burger.setAttribute("aria-expanded", String(open));
  $burger.replaceChildren(icon(open ? "close" : "menu"));
  if (open) $nav.querySelector("a").focus();
}
$burger.addEventListener("click", () => toggleNav(!$nav.classList.contains("open")));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $nav.classList.contains("open")) { toggleNav(false); $burger.focus(); } });
$nav.addEventListener("focusout", (e) => { if (e.relatedTarget && !e.relatedTarget.closest(".topbar")) toggleNav(false); });
document.addEventListener("pointerdown", (e) => { if ($nav.classList.contains("open") && !e.target.closest(".topbar")) toggleNav(false); });
toggleNav(false);

// ---------- API (timeouts, retries, classification, offline) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 530]);

/** Turns a failed response into a visitor-friendly message and a stable code. */
function classifyStatus(status, data) {
  const server = data?.error;
  if (server?.code === "offline") return { code: "offline", message: server.message };
  if (status === 429) return { code: "rate_limited", message: server?.message || "Too many requests right now. Wait a moment and try again." };
  if (status === 404) return { code: server?.code || "not_found", message: server?.message || "We couldn’t find that." };
  if (status === 408 || status === 504 || status === 524) return { code: "timeout", message: "The server took too long to respond. Please try again." };
  if ([502, 503, 520, 521, 522, 523, 530].includes(status)) return { code: server?.code || "unavailable", message: server?.message || "The service is temporarily unavailable. Please try again in a moment." };
  if (status >= 500) return { code: server?.code || "server", message: server?.message || "Something went wrong on our side. Please try again." };
  return { code: server?.code || `http_${status}`, message: server?.message || `The request failed (${status}).` };
}

/** An answer that isn't this site's data: a Wi-Fi sign-in page, a cut-off reply. Worth another try. */
const unexpected = () => Object.assign(new Error("We got an answer we didn’t expect. If you’re on public Wi-Fi, sign in to it first, then try again."), { code: "unexpected", retryable: true });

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
      const data = isJson ? await res.json().catch(() => null) : null;
      if (res.ok) {
        if (!data || typeof data !== "object") throw unexpected();
        Object.defineProperty(data, "__offline", { value: res.headers.get("x-oa-offline") === "1" });
        return data;
      }
      const { code, message } = classifyStatus(res.status, data);
      const ra = Number(res.headers.get("retry-after"));
      lastErr = Object.assign(new Error(message), { status: res.status, code, trace, retryable: RETRYABLE.has(res.status) && code !== "offline", retryAfterMs: ra > 0 && ra <= 8 ? ra * 1000 : undefined });
      if (!lastErr.retryable || (res.status === 429 && !(ra > 0 && ra <= 8))) break;
    } catch (e) {
      if (e?.code === "unexpected") { lastErr = e; continue; }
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
/**
 * Site settings. Generation counts as on only on a fresh answer from the server: with no answer, or a
 * saved copy, it's shown switched off. Only a fresh answer is remembered, so the next page asks again.
 */
async function config() {
  if (state.config) return state.config;
  let cfg;
  try { cfg = await api("/api/config", { retries: 2, timeoutMs: 8000 }); } catch { cfg = {}; }
  if (cfg.generation && !cfg.__offline) state.config = cfg;
  else cfg = { ...cfg, generation: { ...cfg.generation, enabled: false, reason: "unreachable" } };
  return cfg;
}
async function library(force = false) {
  if (!state.library || force) {
    const data = await api("/api/guides");
    if (!Array.isArray(data.guides)) throw unexpected();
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
  const promise = api(`/api/guides/${encodeURIComponent(slug)}${version ? `?version=${encodeURIComponent(version)}` : ""}`, { fresh })
    .then((data) => { if (!data.guide?.app || !Array.isArray(data.guide.phases)) throw unexpected(); return data; });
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
  $net.replaceChildren(...(offline ? [icon("offline"), h("span", {}, "You’re offline. Guides you’ve opened before still work.")] : []));
}
window.addEventListener("online", () => {
  updateNet();
  toast("Back online", "ok");
  if (state.library?.offline) state.library = null;
  if (state.waiting) render(); // this page was only missing a connection
});
window.addEventListener("offline", updateNet);
updateNet();
if ("serviceWorker" in navigator && window.isSecureContext) {
  // The first visit loads before the service worker is running, so ask for the page's data once more:
  // "guides you've opened before still work" is then true for the first guide too.
  if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () => {
    const slug = /^\/g\/([a-z0-9-]+)$/.exec(location.pathname)?.[1];
    for (const url of ["/api/config", "/api/guides", slug && `/api/guides/${slug}`].filter(Boolean)) fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => {});
  }, { once: true });
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => { /* optional enhancement */ }));
}

/** Full-page error with a retry button and the request's trace reference (for support). */
function errorView(e, retry) {
  state.waiting = e.code !== "not_found";
  const heading = { offline: "You’re offline", network: "Connection problem", timeout: "This is taking too long", rate_limited: "Slow down a little", unexpected: "Connection problem", not_found: "Page not found" }[e.code]
    || (e.status >= 500 || e.code === "unavailable" ? "Service hiccup" : "Something went wrong");
  const again = retry && e.code !== "not_found";
  return h("div", { class: "narrow stack" },
    h("h1", {}, heading),
    h("p", { class: "lede" }, e.message),
    h("div", { class: "actions" },
      again ? h("button", { class: "btn primary", type: "button", onclick: retry }, "Try again") : null,
      h("a", { class: again ? "btn" : "btn primary", href: "/" }, "Back to the library")),
    e.trace ? h("p", { class: "small muted" }, "Reference: ", h("code", {}, e.trace)) : null);
}
/** One placeholder per page type, shaped like the page that replaces it. */
function placeholder(path) {
  const rows = (n) => h("div", { class: "skel-rows" }, Array.from({ length: n }, () => h("i", { class: "skel" })));
  return h("div", { class: "loading", "aria-busy": "true" }, h("p", { class: "sr", role: "status" }, "Loading"),
    path === "/" ? [libraryIntro(), h("i", { class: "skel skel-tools" }), rows(9)]
      : path.startsWith("/g/") ? [h("i", { class: "skel skel-title" }), h("i", { class: "skel skel-facts" }), rows(6)]
        : h("i", { class: "skel skel-title" }));
}

// ---------- router ----------
let renderSeq = 0;
const here = () => location.pathname + location.search;
/** `state.autostart` marks an in-app request to start generating (see viewNew); a pasted or cross-site link never carries it. */
function navigate(path, replace = false, navState = {}) {
  state.scroll.set(state.at, window.scrollY);
  if (replace) history.replaceState(navState, "", path); else history.pushState(navState, "", path);
  render();
}
/** Changes the address without changing the page (search and filters). */
function readdress(path) { if (path !== here()) history.replaceState({}, "", path); state.at = here(); }
/** decodeURIComponent that returns null instead of throwing on a malformed address (e.g. /g/%E0). */
const decode = (s) => { try { return decodeURIComponent(s); } catch { return null; } };
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='/']");
  if (!a || a.target === "_blank" || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.hasAttribute("download")) return;
  const href = a.getAttribute("href");
  state.left.set(state.at, href);
  if (/\.md$/.test(href)) return;
  e.preventDefault();
  toggleNav(false);
  if (href === here()) { window.scrollTo(0, 0); return; }
  navigate(href, false, a.hasAttribute("data-autostart") ? { autostart: true } : {});
});
// Back and Forward. A link inside the page only changes the #part, which the page itself handles.
window.addEventListener("popstate", () => {
  if (here() === state.at) return;
  toggleNav(false);
  state.scroll.set(state.at, window.scrollY);
  render({ restore: true });
});

async function render(opts = {}) {
  const my = ++renderSeq;
  const current = () => my === renderSeq;
  /** View-scoped show(): a slow, superseded view can never overwrite the newer page. */
  const show = (...kids) => { if (current()) showNow(...kids); };
  const quiet = opts.quiet === true; // background refresh: no loading placeholder, keep scroll and focus
  const path = location.pathname;
  state.quiet = quiet;
  state.waiting = false;
  state.at = here();
  state.page.abort();
  state.page = new AbortController();
  for (const a of $nav.querySelectorAll("a")) {
    const to = a.getAttribute("href");
    const on = to === path || (path.startsWith("/g/") && to === "/") || (path.startsWith("/runs/") && to === "/new");
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (!quiet) {
    showNow(placeholder(path));
    setTimeout(() => {
      if (current() && $view.querySelector("[aria-busy=true]")) $view.prepend(h("p", { class: "notice", role: "status" }, "Still loading. Your connection seems slow; we’ll keep trying."));
    }, 6000);
  }
  try {
    if (path === "/") await viewHome(show);
    else if (path.startsWith("/g/") && decode(path.slice(3)) != null) await viewGuide(decode(path.slice(3)), show);
    else if (path === "/new") await viewNew(show);
    else if (path.startsWith("/runs/")) await viewRun(path.slice(6), show);
    else if (path === "/about") viewAbout(show);
    else if (LEGAL[path]) viewLegal(path, show);
    else { document.title = "Page not found — OAuth Atlas"; show(errorView({ code: "not_found", message: "There’s no page at this address." })); }
  } catch (e) {
    if (!current()) return;
    if (e.code !== "network" && e.code !== "offline" && e.code !== "timeout" && e.code !== "unexpected" && !e.status) report("render", { message: e.message });
    show(errorView(e, () => render()));
  }
  if (quiet || !current()) return;
  // Move focus to the new page for screen readers, unless the visitor is using the theme menu while the
  // page loaded (taking focus from it would close what they were working in).
  // On the first page the browser's own starting point is right (Tab goes to "Skip to content"). Back
  // returns to the link that was followed.
  const followed = opts.restore && state.left.has(state.at) ? [...$view.querySelectorAll("a")].find((a) => a.getAttribute("href") === state.left.get(state.at)) : null;
  if (followed) followed.focus({ preventScroll: true });
  else if (my > 1 && !document.activeElement?.closest?.(".pick")) $view.focus({ preventScroll: true });
  if (!location.hash) window.scrollTo(0, (opts.restore && state.scroll.get(state.at)) || 0);
}

// ---------- library ----------
const byName = (a, b) => a.name.localeCompare(b.name);
const byWait = (a, b) => (a.wait_days_max - b.wait_days_max) || (a.wait_days_min - b.wait_days_min);
const byLevel = (a, b) => (LEVELS.indexOf(a.difficulty) - LEVELS.indexOf(b.difficulty)) || byWait(a, b);
const SORTS = {
  easiest: ["Easiest first", (a, b) => byLevel(a, b) || byName(a, b)],
  hardest: ["Hardest first", (a, b) => byLevel(b, a) || byName(a, b)],
  wait: ["Shortest wait", (a, b) => byWait(a, b) || byName(a, b)],
  gate: ["By approval gate", (a, b) => (GATES.indexOf(a.gate_type) - GATES.indexOf(b.gate_type)) || byLevel(a, b) || byName(a, b)],
  name: ["Name", byName],
  verified: ["Recently verified", (a, b) => String(b.last_verified).localeCompare(String(a.last_verified)) || byName(a, b)],
};
const DEFAULT_SORT = "easiest";

const libraryIntro = () => h("div", { class: "intro" },
  h("h1", {}, "How hard is your OAuth approval?"),
  h("p", { class: "lede" }, "See what each provider asks for before your users can connect their accounts: your work, the approval and the wait. Every claim is labelled with its evidence."));

const fact = (cls, name, value, ...more) => h("div", { class: `fact ${cls}` }, h("span", { class: "k" }, name), h("span", { class: "v" }, value), more);
/** One provider as one line: who, how hard, your work, the gate, their wait. The whole row is the link. */
function row(g, heading = "h2") {
  const prefetch = () => { if (canPrefetch()) fetchGuide(g.slug).catch(() => {}); };
  const tag = g.needs_recheck ? "Needs re-check" : g.origin === "generated" ? "Written by agents" : null;
  return h("li", { class: "row", onpointerenter: prefetch },
    h("div", { class: "who" }, brandMark(g.name, g.logo),
      h("div", {}, h(heading, {}, h("a", { href: `/g/${g.slug}`, onfocus: prefetch }, g.name)), tag ? h("p", { class: "tag" }, tag) : null)),
    fact("level", "Difficulty", LEVEL[g.difficulty] || g.difficulty, pips(g.difficulty)),
    fact("yours", "Your time", yourTime(g.hands_on_hours_min, g.hands_on_hours_max), bar(g.hands_on_hours_min, g.hands_on_hours_max, HOURS, "you")),
    fact("block", "What blocks you", gateName(g.gate_type), gate(g.gate_type)),
    fact("theirs", "Provider’s wait", theirWait(g.wait_days_min, g.wait_days_max), bar(g.wait_days_min, g.wait_days_max, DAYS, "them")));
}
function columnHeads() {
  const ticks = (scale, list) => h("span", { class: "ticks" }, list.map(([v, t]) => { const e = h("i", {}, t); e.style.left = `${scale(v) * 100}%`; return e; }));
  return h("div", { class: "heads", "aria-hidden": "true" }, h("span", {}, "Provider"), h("span", {}, "Difficulty"),
    h("span", {}, "Your time", ticks(HOURS, [[1, "1 h"], [8, "8 h"], [40, "40 h"]])),
    h("span", {}, "What blocks you"),
    h("span", {}, "Provider’s wait", ticks(DAYS, [[1, "Day"], [7, "Week"], [30, "1 mo"], [90, "3 mo"]])));
}
const gateCard = (type, tag) => h("div", { class: "gate-card" }, gate(type), h("div", {}, h(tag, {}, GATE[type][0]), h("p", { class: "small muted" }, GATE[type][1])));
/** The comparison: column heads, then the rows, grouped under each gate when sorted by gate. */
function comparison(list, sort, heading) {
  const rows = (gs, tag) => h("ul", { class: "routes" }, gs.map((g) => row(g, tag)));
  return h("div", { class: `compare${sort === "gate" ? " by-gate" : ""}` },
    h("p", { class: "small muted note" }, "Times are estimates: solid is the shortest, pale the longest. Bars stretch short times so you can see them."),
    columnHeads(),
    sort === "gate" ? GATES.map((t) => [t, list.filter((g) => g.gate_type === t)]).filter(([, gs]) => gs.length).map(([t, gs]) => h("section", { class: "gate-group" }, gateCard(t, "h2"), rows(gs, "h3"))) : rows(list, heading));
}
const gatesExplained = () => h("details", { class: "tip" }, h("summary", {}, "What the five gates mean", icon("down")), h("div", { class: "gates" }, GATES.map((t) => gateCard(t, "h3"))));

/** Lower-case words without accents or punctuation: "G-Mail!" → "g mail". */
const plain = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const squash = (s) => s.replace(/ /g, "");
// Words that don't say which provider is meant.
const FILLER = new Set("a access account accounts an and any api apis app apps approval approve approved client connect connection data do does for from get getting guide have how i in integration is it login me my need of on or our please read review scopes send setup sign signin sso the their to us use user users using verification verified want we with you your oauth oauth2".split(" "));
/** Small typing mistakes: how many letters differ, counting no further than it needs to. */
function typos(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/**
 * Guides for what someone typed: `exact` matches a name, another name for it, a category or a web address,
 * word by word; `near` is filled only when nothing matches ("gogle", "Google Calendar") and is a suggestion.
 */
function search(guides, typed) {
  const raw = typed.trim().toLowerCase(), t = plain(raw);
  if (!raw) return { exact: guides, near: [] };
  if (!t || (raw.length > 1 && squash(t).length < 2)) return { exact: [], near: [] }; // "c++" isn't a search for "c"
  const host = /^\S+\.\S+$/.test(raw) ? hostOf(/^https?:/.test(raw) ? raw : `https://${raw}`) : "";
  const words = t.split(" ").filter((w) => !FILLER.has(w));
  const all = guides.map((g) => {
    const names = [g.name, g.slug, ...(g.aliases?.names || [])].map(plain), site = hostOf(g.website || ""), sites = [site, ...(g.aliases?.sites || [])].filter(Boolean);
    return { g, names, site, sites, fields: [...names, plain(g.category), ...sites.map(plain)] };
  });
  let exact = all.filter((x) => (host ? x.sites.includes(host) || (x.site && host.endsWith(`.${x.site}`)) : false)
    || x.fields.some((f) => f.includes(t) || (squash(t).length > 3 && squash(f).includes(squash(t)))));
  if (!exact.length && !host && words.length) exact = all.filter((x) => { const has = x.fields.join(" ").split(" "); return words.every((w) => has.some((f) => f.startsWith(w))); });
  const near = exact.length ? [] : all.filter((x) => {
    if (host && x.sites.some((s) => host.endsWith(`.${s}`))) return true;
    const known = x.names.flatMap((n) => [squash(n), ...n.split(" ")]).filter((w) => w.length > 3 && !FILLER.has(w));
    return [...words, squash(words.join(" "))].some((w) => (w.length > 3 || (w.length === 3 && words.length === 1)) && known.some((k) => typos(w, k) <= (Math.min(w.length, k.length) > 6 ? 2 : 1)));
  });
  return { exact: exact.map((x) => x.g), near: near.map((x) => x.g).slice(0, 3) };
}

const perDay = (cfg) => (cfg.generation.perVisitorPerDay ? `, and you can generate ${count(cfg.generation.perVisitorPerDay, "guide")} a day` : "");
const TAKES = "about 2 to 4 minutes";
/** Capitalises a name typed in lower case; leaves "HubSpot" or "airtable.com" as they are. */
const asName = (s) => (/^[a-z][a-z ]*$/.test(s) ? s.replace(/^./, (c) => c.toUpperCase()) : s);
/** No guide for this provider. When generation is off, its button is shown switched off. */
function notCovered(name, cfg, near = [], tag = "h2") {
  const on = cfg?.generation.enabled;
  return h("div", { class: "narrow stack uncovered" }, h(tag, {}, `No guide for ${asName(name)} yet`),
    near.length ? h("p", { class: "near" }, "Did you mean ", near.map((g, i) => [i ? " or " : "", h("a", { href: `/g/${g.slug}` }, g.name)]), "?") : null,
    on ? h("p", {}, `AI agents can research it now. It takes ${TAKES}${perDay(cfg)}.`)
      : h("p", {}, cfg ? "Live generation is switched off right now, so agents can’t research it yet. You can use the guides below today." : "Checking whether AI agents can research it now."),
    h("div", { class: "actions" }, on ? h("a", { class: "btn primary", href: `/new?q=${encodeURIComponent(name)}`, "data-autostart": true }, `Generate a guide for ${asName(name)}`)
      : h("button", { class: "btn", type: "button", disabled: true }, `Generate a guide for ${asName(name)}`)));
}
const savedLibrary = (lib) => (lib.offline ? notice("offline", "You’re seeing the library saved on this device. It may be out of date.") : null);

async function viewHome(show) {
  document.title = "OAuth Atlas — how hard is your OAuth approval?";
  // The guides don't wait for the settings: only the offer to generate one needs them.
  let cfg = state.config;
  const settings = config(), lib = await library();
  const guides = lib.guides;
  const params = new URLSearchParams(location.search);
  let level = LEVEL[params.get("level")] ? params.get("level") : "";
  let sort = SORTS[params.get("sort")] ? params.get("sort") : DEFAULT_SORT;
  let q = params.get("q") || "";

  const input = h("input", { type: "search", id: "q", placeholder: "Search providers", "aria-label": "Search providers", value: q, maxlength: cfg?.maxQueryLength || 120, autocomplete: "off", spellcheck: "false", enterkeyhint: "search" });
  const status = h("p", { class: "sr", role: "status" });
  const results = h("div", { id: "library" });
  const found = () => { const { exact, near } = search(guides, q); return { any: exact.length > 0, near, list: exact.filter((g) => !level || g.difficulty === level).sort(SORTS[sort][1]) }; };
  const draw = () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (level) p.set("level", level);
    if (sort !== DEFAULT_SORT) p.set("sort", sort);
    readdress(`/${p.size ? `?${p}` : ""}`);
    const { list, near, any } = found(), name = q.trim();
    // A search that misses only because of the difficulty filter isn't a provider we don't cover.
    const missing = Boolean(name) && !any;
    status.textContent = list.length ? count(list.length, "guide") : missing ? `No guide for ${name} yet.${near.length ? ` Did you mean ${near.map((g) => g.name).join(" or ")}?` : ""}` : "No guides match";
    results.replaceChildren(...[
      missing ? notCovered(name, cfg, near) : null,
      !list.length && !missing ? h("div", { class: "narrow stack uncovered" }, h("h2", {}, "No guides match"), h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => { level = ""; levels.value = ""; draw(); levels.focus(); } }, "Show every difficulty"))) : null,
      list.length || missing ? comparison(list.length ? list : [...guides].sort(SORTS[sort][1]), sort, "h2") : null,
    ].flat(Infinity).filter(Boolean));
  };
  const pick = (label, options, value, onpick) => { const s = h("select", { "aria-label": label, onchange: () => onpick(s.value) }, options.map(([k, t]) => h("option", { value: k, selected: k === value }, t))); return s; };
  const levels = pick("Difficulty", [["", "Any difficulty"], ...Object.entries(LEVEL)], level, (v) => { level = v; draw(); });
  const sorts = pick("Sort guides", Object.entries(SORTS).map(([k, [t]]) => [k, t]), sort, (v) => { sort = v; draw(); });
  input.addEventListener("input", () => { q = input.value; draw(); });
  // Enter opens the guide when the search leaves exactly one. It never starts a new one.
  const form = h("form", { class: "search", role: "search", onsubmit: (e) => { e.preventDefault(); const { list } = found(); if (q.trim() && list.length === 1) navigate(`/g/${list[0].slug}`); else if (matchMedia("(pointer: coarse)").matches) input.blur(); /* puts the phone keyboard away */ } }, icon("search"), input);

  show(savedLibrary(lib), libraryIntro(), h("div", { class: "tools" }, form, levels, sorts), status, results, gatesExplained());
  draw();
  if (!cfg) settings.then((c) => { cfg = c; if (results.isConnected && results.querySelector(".uncovered")) draw(); });
}

// ---------- guide ----------
/** A claim: its label, the statement, the note and where it comes from. */
function claimBlock(g, c, id) {
  const from = (c.source_ids || []).map((s) => g.sources.find((x) => x.id === s)).filter(Boolean);
  return h("div", { class: "claim", id: id ? `claim-${c.id}` : null },
    evLabel(c.status), h("p", {}, prose(c.text)), c.note ? h("p", { class: "small muted" }, prose(c.note)) : null,
    from.length ? h("div", { class: "links" }, from.map((s) => ext(s.url, s.kind === "probe" ? "What the live check opened" : s.title))) : h("p", { class: "small muted" }, "No source found yet"));
}
/** "Evidence: 1 sourced, 1 uncertain": says the labels, and opens the claims in place. Returns [button, panel]. */
function evidence(g, ids, about) {
  const claims = (ids || []).map((i) => g.claims.find((c) => c.id === i)).filter(Boolean);
  if (!claims.length) return [];
  const kinds = Object.keys(EV).filter((s) => claims.some((c) => c.status === s));
  const words = kinds.map((s) => (claims.length > 1 ? `${claims.filter((c) => c.status === s).length} ${s}` : s)).join(", ");
  const panel = h("div", { class: "panel", hidden: true });
  const btn = h("button", { type: "button", class: "ev-btn", "aria-expanded": "false", onclick: () => btn.setOpen(panel.hidden) }, icon(kinds.at(-1)), h("span", {}, `Evidence: ${words}`), h("span", { class: "sr" }, ` for ${about}`), icon("down", "chev"));
  btn.setOpen = (open) => { if (open && !panel.firstChild) panel.append(...claims.map((c) => claimBlock(g, c))); panel.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  return [btn, panel];
}

/** Everything after the steps: [id, name, how many, build]. Closed until asked for; nothing is left out. */
function laterSections(g) {
  const entry = (tag) => (title, ...kids) => h("li", { class: "item" }, h(tag, {}, title), ...kids);
  const item = entry("h4"), top = entry("h3"); // directly under a section, or inside one of its parts
  const list = (items) => h("ul", { class: "items" }, items);
  const part = (title, id, ...kids) => h("section", { class: "part", id }, h("h3", {}, title), ...kids);
  const review = [...(g.open_questions || []), ...(g.review?.open_issues || []).map((i) => `${asName(String(i.severity))}: ${i.problem}`)];
  const pages = g.sources.filter((s) => s.kind !== "probe");
  const CHECK = { discovery: "Published OAuth settings", authorize_endpoint: "Sign-in address", link: "Link" };
  return [
    ["requirements", "Requirements", g.requirements?.length, () => list(g.requirements.map((r) => top(r.item, h("p", { class: "small muted" }, FOR[r.required_for] || r.required_for), h("p", {}, prose(r.detail)), evidence(g, r.claim_ids, r.item))))],
    ["scopes", "Scopes", g.scopes?.tiers?.length, () => [h("p", {}, prose(g.scopes.notes)), list(g.scopes.tiers.map((t) => top(t.tier, h("p", { class: "scopes" }, t.examples.map((x) => [h("code", {}, x), " "])), h("p", {}, prose(t.review_impact)))))]],
    ["troubleshooting", "Common problems", (g.blockers?.length || 0) + (g.nuances?.length || 0), () => [
      g.nuances?.length ? part("Know before you plan", "nuances", list(g.nuances.map((x) => item(x.title, h("p", {}, prose(x.detail)), evidence(g, x.claim_ids, x.title))))) : null,
      g.blockers?.length ? part("If you get stuck", "stuck", list(g.blockers.map((b) => item(b.symptom, h("dl", { class: "pairs" }, h("dt", {}, "Likely cause"), h("dd", {}, prose(b.cause)), h("dt", {}, "What to do"), h("dd", {}, prose(b.fix))), evidence(g, b.claim_ids, b.symptom))))) : null]],
    ["agent", "What an agent can do", g.agent_assist.can_do.length, () => [
      part("An agent can", "agent-can", h("ul", { class: "bullets" }, g.agent_assist.can_do.map((x) => h("li", {}, x)))),
      part("You must", "you-must", h("ul", { class: "bullets" }, g.agent_assist.you_must.map((x) => h("li", {}, x)))),
      (g.agent_assist.drafts || []).map((d, i) => part(`Draft: ${d.title}`, `draft-${i + 1}`, h("pre", { tabindex: "0" }, d.content),
        h("button", { class: "btn", type: "button", onclick: async () => { if (!(await copyText(d.content, "Draft copied"))) toast("Your browser blocked clipboard access. Select the text and copy it.", "warn"); } }, "Copy draft")))]],
    ["evidence", "Evidence and sources", g.claims.length, () => [
      h("div", { class: "items" }, g.claims.map((c) => claimBlock(g, c, true))),
      g.probes?.length ? part("Live checks", "checks", list(g.probes.map((p) => item(`${CHECK[p.check] || asName(p.check.replace(/_/g, " "))}${p.label && !/^s\d+$/.test(p.label) ? `: ${p.label}` : ""}`, h("code", {}, p.target), h("p", { class: "small muted" }, `${{ pass: "Passed", fail: "Failed" }[p.outcome] || "Inconclusive"}, ${dateLabel(p.at)}. `, prose(p.result)))))) : null,
      g.oauth_metadata ? part("OAuth settings the provider publishes", "settings", h("pre", { tabindex: "0" }, JSON.stringify(g.oauth_metadata, null, 2))) : null,
      part("Sources", "sources", list(pages.map((s) => h("li", { class: "item" }, h("div", { class: "links" }, ext(s.url, s.title)), h("p", { class: "small muted" }, `${asName(s.kind.replace(/_/g, " "))}${s.retrieved_at ? `, retrieved ${dateLabel(s.retrieved_at)}` : ""}`))))),
      review.length || g.review?.summary ? part("Open questions and review notes", "review", review.length ? h("ul", { class: "bullets" }, review.map((x) => h("li", {}, prose(x)))) : null, g.review?.summary ? h("p", { class: "small muted" }, `Checker verdict: ${g.review.verdict}. ${g.review.summary}`) : null) : null]],
  ].filter((s) => s[2]);
}

const why = (g) => h("details", { class: "why" }, h("summary", {}, "Why these answers", icon("down")), h("dl", { class: "items" }, [
  ["Overview", g.summary], ["Difficulty", g.difficulty.rationale], ["Your time", g.time.hands_on.note], ["The provider’s wait", g.time.approval_wait.note],
  ["What blocks you", `${g.gate.description}${g.gate.needed_when ? ` Needed when: ${g.gate.needed_when}` : ""}`],
  ["Total time to production", g.time.total_to_production], ["Starting without your own OAuth app", g.managed_option.note],
].filter(([, v]) => v).map(([k, v]) => h("div", { class: "item" }, h("dt", {}, k), h("dd", {}, prose(v))))));

async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done, "ok"); return true; } catch { return false; }
}
/** Link, Markdown (copy or file) and print, in one menu. An older version shares itself, not the current one. */
function shareMenu(slug, old) {
  const which = old ? `?version=${old}` : "", md = `/g/${slug}.md${which}`;
  const entry = (tag, label, attrs) => h(tag, { ...attrs, type: tag === "button" ? "button" : null, role: "menuitem", tabindex: "-1" }, label);
  const items = [
    entry("button", "Copy link", { onclick: async () => { const link = `${location.origin}/g/${slug}${which}${location.hash}`; if (!(await copyText(link, "Link copied"))) toast(link); } }),
    entry("button", "Copy as Markdown", { onclick: async () => {
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 10000);
      try {
        const res = await fetch(md, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        if (!(await copyText(await res.text(), "Markdown copied"))) toast("Your browser blocked clipboard access. Download it instead.", "warn");
      } catch { toast(navigator.onLine === false ? "You’re offline. Try again when you reconnect." : "Couldn’t fetch the Markdown. Try again.", "warn"); } finally { clearTimeout(t); }
    } }),
    entry("a", "Download Markdown", { href: md, download: `${slug}-oauth-guide.md` }),
    entry("button", "Print or save as PDF", { onclick: () => window.print() }),
  ];
  const btn = h("button", { type: "button", class: "btn", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": "share-menu" }, icon("share"), h("span", { class: "btn-text" }, "Share or save"));
  const box = h("div", { id: "share-menu", class: "menu", role: "menu", "aria-label": "Share or save", hidden: true }, items);
  const close = menuButton(btn, box, items, { signal: state.page.signal });
  box.addEventListener("click", () => close());
  return h("div", { class: "pick share" }, btn, box);
}
// A printed guide is complete: every closed part opens for the printer and closes again afterwards.
let openedForPrint = [];
window.addEventListener("beforeprint", () => { openedForPrint = [...$view.querySelectorAll("details:not([open])")]; openedForPrint.forEach((d) => { d.open = true; }); });
window.addEventListener("afterprint", () => { openedForPrint.forEach((d) => { d.open = false; }); openedForPrint = []; });

/**
 * The steps as one route. The first unfinished step is open with its evidence; the rest show who does
 * them, how long they take and how well they're supported, and open on demand.
 */
function stepRoute(g, slug, version) {
  const key = `progress:${slug}:v${version}`;
  const known = new Set(g.phases.flatMap((p) => p.steps.map((s) => `${p.id}:${s.id}`)));
  const read = (k) => { const v = store.get(k, null); return Array.isArray(v) ? v.filter((x) => known.has(x)) : null; };
  let done = new Set(read(key) || []), carried = 0, kept = store.works();
  // A new version of the guide keeps the ticks for the steps it still has.
  if (!read(key)) for (let v = version - 1; v > 0 && !carried; v--) { const old = read(`progress:${slug}:v${v}`); if (old?.length) { done = new Set(old); carried = v; } }
  const text = h("p", { class: "muted small", role: "status" });
  const steps = [];
  const next = () => steps.find((x) => !done.has(x.key));
  const refresh = () => {
    const n = steps.filter((x) => done.has(x.key)).length, cur = next();
    const where = kept ? "saved in this browser" : "but this browser isn’t saving it, so it’s lost when you leave";
    text.textContent = `${cur ? `${n} of ${count(steps.length, "step")} done` : `All ${count(steps.length, "step")} done`}${n || cur ? `, ${where}` : ""}.${carried ? ` Carried over from version ${carried}.` : ""}${cur ? " Times are estimates." : ""}`;
    again.hidden = !n;
    for (const x of steps) {
      const d = done.has(x.key);
      x.li.classList.toggle("done", d);
      x.li.classList.toggle("current", x === cur);
      x.box.checked = d;
      x.act.replaceChildren(d ? "Mark as not done" : "Mark as done", h("span", { class: "sr" }, `: ${x.title}`));
      x.act.classList.toggle("primary", x === cur);
    }
  };
  const mark = (x, value, focus) => {
    const wasCurrent = x === next();
    done = new Set(read(key) || done); // another tab may have changed it
    if (value) done.add(x.key); else done.delete(x.key);
    kept = store.set(key, [...done]);
    refresh();
    x.open(!value, !value);
    const cur = next();
    if (value && wasCurrent && cur) { cur.open(true, true); if (focus) { cur.toggle.focus({ preventScroll: true }); const y = cur.toggle.getBoundingClientRect().top; if (y < 150 || y > window.innerHeight / 2) cur.li.scrollIntoView(); } }
    else if (value && focus) x.toggle.focus();
  };
  const again = h("button", { type: "button", class: "btn", onclick: () => {
    if (!window.confirm("Clear your progress on this guide?")) return;
    done = new Set();
    carried = 0;
    kept = store.set(key, []);
    refresh();
    steps.forEach((x) => x.open(x === next(), x === next()));
    steps[0].toggle.focus();
  } }, "Clear progress");
  window.addEventListener("storage", (e) => { if (e.key === key) { done = new Set(read(key) || []); refresh(); } }, { signal: state.page.signal });
  const phases = g.phases.map((p) => h("section", { class: "phase" }, h("h3", {}, p.name), h("p", { class: "muted" }, prose(p.goal)), h("ol", {}, p.steps.map((s) => {
    const x = { key: `${p.id}:${s.id}`, title: s.title }, id = `step-${p.id}-${s.id}`;
    const [evBtn, evPanel] = evidence(g, s.claim_ids, s.title);
    x.box = h("input", { type: "checkbox", class: "check", id, "aria-label": `Done: ${s.title}`, onchange: () => mark(x, x.box.checked, false) });
    x.act = h("button", { type: "button", class: "btn", onclick: () => mark(x, !done.has(x.key), true) });
    x.toggle = h("button", { type: "button", class: "step-title", "aria-expanded": "false", "aria-controls": `${id}-detail`, onclick: () => x.open(x.toggle.getAttribute("aria-expanded") !== "true") }, h("span", {}, `${steps.length + 1}. ${s.title}`), icon("down", "chev"));
    x.open = (open, withEvidence) => { x.li.classList.toggle("open", open); x.toggle.setAttribute("aria-expanded", String(open)); if (evBtn && (withEvidence || !open)) evBtn.setOpen(open); };
    x.li = h("li", { class: `step by-${s.owner}` }, x.box, h("div", { class: "step-body" },
      h("h4", {}, x.toggle),
      h("div", { class: "meta" }, h("span", { class: `owner ${s.owner}` }, icon(ICONS[s.owner] ? s.owner : "you"), OWNER[s.owner] || s.owner), h("span", { class: "muted" }, s.effort)),
      h("div", { class: "step-detail", id: `${id}-detail` }, h("p", {}, prose(s.detail)), s.url ? h("div", { class: "links" }, ext(s.url, `Open ${hostOf(s.url)}`)) : null),
      evBtn, evPanel, h("div", { class: "step-act" }, x.act)));
    steps.push(x);
    return x.li;
  }))));
  refresh();
  next()?.open(true, true);
  const all = h("button", { type: "button", class: "btn", "aria-pressed": "false", onclick: () => {
    const on = all.getAttribute("aria-pressed") !== "true";
    all.setAttribute("aria-pressed", String(on));
    steps.forEach((x) => x.open(on || x === next()));
  } }, "Show every step in full");
  return { phases, text, tools: h("div", { class: "actions" }, again, all), reveal: (el) => steps.find((x) => x.li.contains(el))?.open(true) };
}

const RECHECK_REASON = {
  probe_changed: "our weekly live checks found that an endpoint or link behaves differently than when this guide was verified",
  feedback: "readers reported that something in it is wrong or out of date",
};
/** "Needs re-check": shown while the guide has an open re-check item. */
function recheckNotice(r) {
  const reasons = (r?.reasons || []).map((k) => RECHECK_REASON[k]).filter(Boolean);
  if (!reasons.length) return null;
  const el = notice("alert", h("strong", {}, "Needs re-check. "), `Since ${dateLabel(r.since)}, ${reasons.join(", and ")}. It’s queued for re-research; until then, confirm the affected steps with the provider.`);
  el.classList.add("recheck");
  return el;
}
/** An older version says so, and links to the current one. */
const currentOf = (data) => (data.versions || []).find((v) => v.status === "published")?.version;
const isOld = (data) => Boolean(currentOf(data)) && currentOf(data) !== data.version;
function versionNotice(data, slug) {
  const current = currentOf(data);
  return isOld(data) ? notice("alert", h("strong", {}, `This is version ${data.version}, not the current one. `), h("a", { href: `/g/${slug}` }, `Open version ${current}`)) : null;
}

async function viewGuide(slug, show) {
  const ver = new URLSearchParams(location.search).get("version");
  const data = await fetchGuide(slug, ver).catch((e) => { if (e.status === 404) return e; throw e; });
  if (data.code === "version_not_found") {
    readdress(`/g/${slug}${location.hash}`);
    toast("That version doesn’t exist. This is the current one.", "warn");
    return viewGuide(slug, show);
  }
  if (data instanceof Error) {
    document.title = "No guide yet — OAuth Atlas";
    const [lib, cfg] = await Promise.all([library(), config()]);
    show(savedLibrary(lib), notCovered(slug.replace(/-/g, " "), cfg, (({ exact, near }) => [...exact, ...near].slice(0, 3))(search(lib.guides, slug.replace(/-/g, " "))), "h1"), comparison([...lib.guides].sort(SORTS[DEFAULT_SORT][1]), DEFAULT_SORT, "h2"));
    return;
  }
  const g = data.guide, hands = g.time.hands_on, wait = g.time.approval_wait;
  document.title = `${g.app.name} OAuth app setup — OAuth Atlas`;
  const route = stepRoute(g, slug, data.version);
  const later = laterSections(g).map(([id, name, n, build]) => [id, name, h("details", { id, class: "later" }, h("summary", {}, h("h2", {}, name), h("span", { class: "muted" }, String(n)), icon("down")), h("div", { class: "later-body" }, build()))]);
  const parts = [["steps", "Steps"], ...later.map(([id, name]) => [id, name])];
  const side = h("nav", { class: "side", "aria-label": "On this page" }, parts.map(([id, t]) => h("a", { href: `#${id}`, onclick: (e) => { if (location.hash === e.currentTarget.hash) goTo(); } }, t)));
  const jump = h("select", { class: "jump", "aria-label": "Jump to a section", onchange: () => { if (location.hash !== `#${jump.value}`) history.pushState({}, "", `#${jump.value}`); goTo(false); } }, parts.map(([id, t]) => h("option", { value: id }, t)));
  const again = h("span", {});
  config().then((cfg) => again.append(cfg.generation.enabled ? h("a", { class: "text-link", href: `/new?q=${encodeURIComponent(g.app.name)}&force=1` }, "Research this provider again")
    : h("button", { class: "btn", type: "button", disabled: true }, "Research again (switched off)")));

  show(
    h("header", { class: "guide-head" }, brandMark(g.app.name, data.logo, "big"),
      h("div", {}, h("h1", {}, g.app.name), h("p", { class: "small muted" }, `Verified ${dateLabel(g.meta?.last_verified)}. ${g.meta?.origin === "generated" ? "Written by agents, not reviewed by a person." : "Curated and spot-checked."}`)),
      shareMenu(slug, isOld(data) ? data.version : null)),
    data.__offline ? notice("offline", "You’re reading a copy saved on this device because the network is unavailable or slow. It may be out of date.") : null,
    versionNotice(data, slug),
    recheckNotice(data.recheck),
    h("div", { class: "decision" },
      fact("block", "What blocks you", gateName(g.gate.type), h("p", { class: "small muted" }, GATE[g.gate.type]?.[1], g.gate.needed_when ? [" ", h("strong", {}, "When it applies: "), g.gate.needed_when] : null), gate(g.gate.type)),
      fact("level", "Difficulty", LEVEL[g.difficulty.level] || g.difficulty.level, pips(g.difficulty.level)),
      fact("yours", "Your time", about(yourTime(hands.min_hours, hands.max_hours)), bar(hands.min_hours, hands.max_hours, HOURS, "you")),
      fact("theirs", "Provider’s wait", about(theirWait(wait.min_days, wait.max_days)), bar(wait.min_days, wait.max_days, DAYS, "them")),
      fact("without", "Start without your own OAuth app", START[g.managed_option.available] || g.managed_option.available)),
    why(g),
    h("div", { class: "columns" }, h("div", { class: "rail" }, side, jump), h("div", { class: "flow" },
      h("section", { id: "steps" },
        h("div", { class: "steps-head" }, h("div", {}, h("h2", {}, "Steps"), route.text), route.tools),
        h("details", { class: "tip" }, h("summary", {}, "What tested, sourced and uncertain mean", icon("down")), legend()),
        route.phases),
      later.map(([, , el]) => el),
      h("footer", { class: "guide-foot" }, feedbackBox(slug, data.version),
        h("p", { class: "small muted" }, [g.app.category, `Version ${data.version}`].filter(Boolean).join(". "), ". ", g.app.website ? ext(g.app.website) : null),
        data.versions?.length > 1 ? h("p", { class: "small muted" }, "All versions: ", data.versions.map((v, i) => [i ? ", " : "", h("a", { href: `/g/${slug}?version=${v.version}` }, `version ${v.version}`), ` (${v.origin}, ${dateLabel(v.created_at)})`])) : null,
        h("div", { class: "actions" }, h("button", { type: "button", class: "btn", onclick: () => { window.scrollTo(0, 0); $view.focus({ preventScroll: true }); } }, "Back to top"), again)))),
  );

  /** Opens whatever holds the #part in the address and brings it into view (sections, claims, steps). */
  function goTo(focusIt = true) {
    const el = document.getElementById(decode(location.hash.slice(1)) || "");
    if (!el || !$view.contains(el) || el === $view) return;
    for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    route.reveal(el);
    $view.querySelector(".target")?.classList.remove("target");
    if (el.matches(".claim")) el.classList.add("target");
    (el.closest(".step") || el).scrollIntoView();
    if (!focusIt) return; // choosing from the list keeps you in the list
    const focus = el.matches("details") ? el.querySelector("summary") : el;
    if (!focus.matches("summary, input")) focus.tabIndex = -1;
    focus.focus({ preventScroll: true });
  }
  if (!$view.contains(side)) return; // a newer page took over
  window.addEventListener("hashchange", () => goTo(), { signal: state.page.signal });
  const mark = () => {
    const at = parts.filter(([id]) => document.getElementById(id)?.getBoundingClientRect().top < window.innerHeight * 0.35).at(-1)?.[0] || "steps";
    side.querySelectorAll("a").forEach((a) => { if (a.hash === `#${at}`) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
    if (document.activeElement !== jump) jump.value = at;
  };
  let queued = false;
  window.addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; mark(); }); } }, { passive: true, signal: state.page.signal });
  if (!state.quiet) goTo();
  mark();
}

function feedbackBox(slug, version) {
  const sentKey = `feedback:${slug}`;
  const already = store.get(sentKey, null);
  const box = h("div", { class: "feedback" }, h("h2", {}, "Was this guide right for you?"));
  const thanks = () => h("p", { class: "small muted thanks", tabindex: "-1" }, "Thanks, you’ve sent feedback on this guide.");
  const row = h("div", { class: "actions" });
  const labels = { helpful: "Helpful", outdated: "Outdated", wrong: "Something’s wrong", missing: "Missing info" };
  for (const kind of Object.keys(labels)) {
    row.append(h("button", { class: "btn", type: "button", "aria-pressed": String(already === kind), disabled: already ? true : null, onclick: async (e) => {
      const btn = e.currentTarget;
      if (navigator.onLine === false) return toast("You’re offline. Send feedback when you reconnect.", "warn");
      if (row.hasAttribute("aria-busy")) return;
      row.setAttribute("aria-busy", "true"); // not disabled yet: that would drop the keyboard's place
      try {
        const res = await api(`/api/guides/${encodeURIComponent(slug)}/feedback`, { method: "POST", body: JSON.stringify({ kind, version }), retries: 2 });
        store.set(sentKey, kind);
        btn.setAttribute("aria-pressed", "true");
        box.append(thanks());
        box.querySelector(".thanks").focus({ preventScroll: true });
        row.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        toast(res?.queued ? "Thanks: this guide is now queued for a re-check" : "Thanks: feedback recorded", "ok");
        if (res?.queued) {
          state.guides.clear(); state.library = null; state.fresh.add(slug);
          await render({ quiet: true }); // shows the "Needs re-check" notice without moving the page
          $view.querySelector(".thanks")?.focus({ preventScroll: true });
        }
      } catch (err) {
        toast(err.message, "warn");
      } finally { row.removeAttribute("aria-busy"); }
    } }, labels[kind]));
  }
  box.append(row);
  if (already) box.append(thanks());
  return box;
}

// ---------- runs: the same progress on /new while it happens and on /runs/<id> afterwards ----------
const RUN_STEP = { plan: "Plan the research", research: "Read the provider’s pages", probe: "Run live checks", write: "Write the guide", evidence_gate: "Check every claim has evidence", check: "Review by a second agent", publish: "Publish the guide" };
/** Some failures are ours to fix, so a visitor gets the consequence, not the cause. */
const forVisitors = (code, message) => (code === "llm_auth" ? "New guides can’t be generated right now. The problem is on our side, and the guides we have still work." : message);

/** The steps of a run, in the order they happened. Only steps the server reports are ever shown. */
function runRoute() {
  const el = h("ol", { class: "run-steps", "aria-label": "Progress" });
  let last = null, seen = 0;
  const paint = (r, s, status) => {
    r.dataset.status = status;
    r.className = `run-step ${status}`;
    const notes = [...(s.detail?.issues || []).map((i) => `${asName(String(i.severity))}: ${i.problem}`), ...(s.detail?.changes || [])].slice(0, 5);
    r.replaceChildren(h("span", { class: "node", "aria-hidden": "true" }, status === "started" ? h("span", { class: "spinner" }) : icon(status === "done" ? "check" : "alert")),
      h("div", {}, h("strong", {}, RUN_STEP[s.phase] || asName(String(s.phase).replace(/_/g, " "))), h("p", { class: "muted" }, prose(forVisitors(s.detail?.code, s.message))), notes.length ? h("ul", { class: "bullets small muted" }, notes.map((x) => h("li", {}, prose(x)))) : null),
      h("span", { class: "small muted" }, s.duration_ms != null ? elapsed(s.duration_ms) : status === "started" ? "Now" : ""));
  };
  return {
    el,
    add(s) {
      if (s.seq) { if (s.seq <= seen) return; seen = s.seq; }
      const open = last?.r.dataset.status === "started";
      if (open && s.status !== "started" && last.s.phase === s.phase) { paint(last.r, s, s.status); last.s = s; return; }
      if (open) paint(last.r, last.s, "done"); // steps run one after another, so a new one means this ended
      const r = h("li", {});
      el.append(r);
      paint(r, s, s.status);
      last = { r, s };
    },
    /** The run is over: nothing may keep spinning. */
    end(status) { if (last?.r.dataset.status === "started") paint(last.r, last.s, status); },
  };
}
const runHead = (title, type) => h("div", { class: "run-head" }, h("h1", {}, title), gate(type));

// ---------- generate ----------
const SWITCHED_OFF = {
  unreachable: "We couldn’t check whether live generation is on. Check your connection and reload.",
  default: "Live generation is switched off right now. The guides below are ready to use.",
};
const LAST_RUN = "run:last";
async function viewNew(show) {
  document.title = "Generate a guide — OAuth Atlas";
  const cfg = await config();
  const params = new URLSearchParams(location.search);
  const asked = params.get("q") || "", force = params.get("force") === "1";
  const on = cfg.generation.enabled;
  state.waiting = cfg.generation.reason === "unreachable";
  const last = store.get(LAST_RUN, null); // a run this visitor left; the agents keep going without the page
  const unfinished = /^run_[a-z0-9]{1,40}$/.test(last?.id || "") && Date.now() - last.at < 600000
    ? notice("agent", `You left while ${asName(String(last.query))} was being researched. `, h("a", { href: `/runs/${last.id}` }, "See how it’s going")) : null;
  const input = h("input", { type: "text", id: "gen-q", value: asked, maxlength: cfg.maxQueryLength || 120, autocomplete: "off", spellcheck: "false", required: true, disabled: !on });
  const btn = h("button", { class: "btn primary", type: "submit", disabled: !on }, "Generate guide");
  const form = h("form", { class: "stack", onsubmit: (e) => { e.preventDefault(); start(); } }, h("label", { for: "gen-q" }, "Provider name or website"), h("div", { class: "ask" }, input, btn));
  const intro = h("div", { class: "narrow stack" },
    h("h1", {}, force ? "Research a provider again" : "Generate a guide"),
    h("p", { class: "lede" }, `AI agents read the provider’s documentation, check its OAuth addresses and write the guide. A second agent reviews it. It takes ${TAKES}${on ? perDay(cfg) : ""}.${force ? " The current version stays available." : ""}`),
    on ? null : notice("alert", SWITCHED_OFF[cfg.generation.reason] || SWITCHED_OFF.default),
    unfinished, form);
  if (!on) { // the form shows what the product does; nothing here can start a run
    show(intro, comparison([...(await library()).guides].sort(SORTS[DEFAULT_SORT][1]), DEFAULT_SORT, "h2"));
    return;
  }
  const out = h("div", { class: "narrow stack run-out" });
  show(intro, out);
  let human = null;
  if (cfg.generation.turnstileSiteKey) {
    btn.disabled = true; // until the check is passed, and again each time its answer has been used
    human = await mountTurnstile(form, cfg.generation.turnstileSiteKey, (passed) => { btn.disabled = !passed; });
    if (!human) out.replaceChildren(notice("alert", "The human check couldn’t load. A content blocker or a network filter may be stopping challenges.cloudflare.com. Allow it and reload to generate a guide."));
  }
  // Start straight away only when this visitor asked for it inside the app (a "Generate" button). A
  // pasted or cross-site link to /new?q=… just fills in the form, so nobody can make a visitor's
  // browser spend their daily run (and our model budget) by sending them a link (OA-29).
  const autostart = history.state?.autostart === true;
  if (autostart) history.replaceState({}, "", here()); // a reload doesn't start again
  if (autostart && asked && !human && !cfg.generation.turnstileSiteKey) start();

  async function start() {
    const query = input.value.trim();
    if (!query) { input.focus(); return; }
    if (navigator.onLine === false) { out.replaceChildren(notice("offline", "You’re offline. Generating a guide needs a connection.")); return; }
    btn.disabled = true;
    intro.hidden = true;
    document.title = `Researching ${asName(query)} — OAuth Atlas`;
    const steps = runRoute();
    const said = h("span", {}, "Starting"), clock = h("span", { class: "muted", "aria-hidden": "true" });
    const statusLine = h("p", { class: "run-status", role: "status" }, said);
    const actions = h("div", { class: "actions" });
    const note = h("p", { class: "lede" }, `The guide opens here when it’s ready, usually in ${TAKES}. Keep this page open.`);
    const head = h("div", { class: "run-top" }, runHead(`Researching ${asName(query)}`, "required_review"), note, h("div", { class: "run-line" }, statusLine, clock), actions);
    out.replaceChildren(head, steps.el);
    const title = head.querySelector("h1");
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    const t0 = Date.now();
    let runId = null, finished = false;
    const setLive = (text) => { if (!finished && said.textContent !== text) said.textContent = text; };
    const tick = setInterval(() => { clock.textContent = elapsed(Date.now() - t0); }, 1000);

    const fail = (message, { retryable = false, refunded = false, code } = {}) => {
      finished = true;
      store.set(LAST_RUN, null);
      clearInterval(tick);
      steps.end("failed");
      if (code === "llm_auth") state.config = null; // ask the server again: generation is now off
      const limit = /limit$/.test(code || "");
      title.textContent = limit ? "Today’s limit is reached" : "The guide wasn’t finished";
      note.remove();
      statusLine.replaceChildren(icon("alert"), h("span", {}, forVisitors(code, message), refunded ? " This didn’t count toward your daily limit." : ""));
      const retry = retryable && code !== "llm_auth";
      actions.replaceChildren(...[
        retry ? h("button", { class: "btn primary", type: "button", onclick: () => { if (human) edit(); else start(); } }, "Try again") : null,
        h("a", { class: retry ? "btn" : "btn primary", href: "/" }, "Back to the library"),
        limit || code === "llm_auth" ? null : h("button", { class: "btn", type: "button", onclick: edit }, "Change the provider"),
        runId ? h("a", { class: "text-link", href: `/runs/${runId}` }, "View run log") : null].filter(Boolean));
      if (out.isConnected) title.focus({ preventScroll: true });
    };
    const edit = () => { intro.hidden = false; out.replaceChildren(); input.focus(); };
    // The visitor may have moved to another page meanwhile; the finished guide must not pull them back.
    const succeed = (slug) => { if (!slug) return fail("The run ended without a guide. Please try again.", { retryable: true }); finished = true; store.set(LAST_RUN, null); state.library = null; state.guides.clear(); toast("Guide published", "ok"); if (out.isConnected) navigate(`/g/${slug}`, true); };
    const onEvent = (event, data) => {
      if (event === "run") { runId = data.run_id; store.set(LAST_RUN, { id: runId, query, at: Date.now() }); setLive("Agents are working"); }
      if (event === "step") { steps.add(data); if (data.status === "started" && RUN_STEP[data.phase]) setLive(RUN_STEP[data.phase]); }
      if (event === "done") succeed(data.slug);
      if (event === "error") fail(`The agents couldn’t finish: ${data.message}`, data);
      return finished; // stop reading, even if the connection stays open
    };

    // Until the server answers, a stalled connection must not hang the page: abort after 30 s.
    const ctrl = new AbortController();
    const headerTimer = setTimeout(() => ctrl.abort(), 30000);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ query, force, turnstileToken: human?.token() || undefined }),
      });
      clearTimeout(headerTimer);
      runId = res.headers.get("x-run-id") || runId;
      const type = res.headers.get("content-type") || "";
      if (type.includes("application/json") || !res.ok) {
        const data = type.includes("json") ? await res.json().catch(() => ({})) : {};
        if (data.cached) { finished = true; navigate(`/g/${data.slug}`, true); return; }
        const { code, message } = classifyStatus(res.status, data);
        const retryAfter = Number(res.headers.get("retry-after")) || 0;
        if (data?.error?.code === "not_configured" || data?.error?.code === "disabled") { state.config = null; finished = true; if (out.isConnected) render(); return; }
        if (res.status >= 500) report("api", { message: `POST /api/generate: ${message}`, status: res.status, code: data?.error?.code, trace: res.headers.get("x-trace-id") || undefined });
        return fail(message, { code: data?.error?.code || code, retryable: res.status >= 500 || (res.status === 429 && retryAfter > 0 && retryAfter <= 120) });
      }
      if (!res.body) return fail("Your browser can’t stream live progress. Follow the run log instead.");
      setLive("Agents are working");
      await readSse(res.body, onEvent, { idleMs: 45000 });
    } catch (e) {
      // Stream dropped (flaky network, sleep, proxy timeout) or the server never answered.
      if (runId) report("stream", { message: `stream dropped: ${e?.message || e}`, code: "stream" });
    } finally {
      clearTimeout(headerTimer);
      if (!finished && runId) await pollRun(runId, steps, { succeed, fail, setLive });
      else if (!finished) fail(navigator.onLine === false ? "You went offline before the run started. Reconnect and try again." : "The server didn’t respond in time, so the run may not have started. Check your connection and try again.", { retryable: true });
      clearInterval(tick);
      btn.disabled = Boolean(human);
      human?.reset();
    }
  }
}

/** After a dropped stream, follow the run through GET /api/runs/:id until it finishes. */
async function pollRun(runId, steps, { succeed, fail, setLive }) {
  setLive("The connection dropped. The run continues, and we’re checking on it");
  let misses = 0;
  for (let i = 0; i < 60; i++) {
    await sleep(i < 5 ? 3000 : 6000);
    if (navigator.onLine === false) { setLive("You’re offline. The run continues, and we’ll catch up when you reconnect"); continue; }
    let run;
    try { run = await api(`/api/runs/${runId}`, { timeoutMs: 10000, retries: 1 }); misses = 0; } catch (e) {
      if (e.status === 404) return fail("This run couldn’t be found. Please try again.", { retryable: true });
      if (++misses >= 3) setLive("Still trying to reach the server");
      continue;
    }
    setLive("Agents are working");
    (run.steps || []).forEach((s) => steps.add(s));
    if (run.status === "succeeded" && run.result_slug) return succeed(run.result_slug);
    if (run.status === "failed") return fail(`The agents couldn’t finish: ${run.error_message || run.error_code}`, { retryable: true, code: run.error_code });
    if (run.status === "abandoned") return fail("The run stopped when the connection dropped. Please try again.", { retryable: true });
  }
  fail("Still waiting on this run. Open the run log to check later.");
}

/** Minimal SSE reader over a fetch body, until it ends or `onEvent` returns true. Throws if nothing (not even a heartbeat) arrives for idleMs. */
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
      if (data) { try { if (onEvent(event, JSON.parse(data)) === true) { reader.cancel().catch(() => {}); return; } } catch { /* ignore malformed */ } }
    }
  }
}

function mountTurnstile(form, siteKey, onChange) {
  return new Promise((resolve) => {
    const box = h("div", {});
    form.after(box);
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    const giveUp = setTimeout(() => resolve(null), 15000);
    s.onload = () => {
      clearTimeout(giveUp);
      try {
        const id = window.turnstile.render(box, { sitekey: siteKey, callback: () => onChange(true), "expired-callback": () => onChange(false), "error-callback": () => onChange(false) });
        resolve({ token: () => window.turnstile.getResponse(id), reset: () => window.turnstile.reset(id) });
      } catch { resolve(null); }
    };
    s.onerror = () => { clearTimeout(giveUp); resolve(null); };
    document.head.append(s);
  });
}

// ---------- run log ----------
async function viewRun(id, show) {
  const run = await api(`/api/runs/${encodeURIComponent(id)}`);
  const name = asName(String(run.target_slug).replace(/-/g, " "));
  const [title, type] = { succeeded: [`Researched ${name}`, "self_serve"], failed: [`Research on ${name} failed`, "required_review"], abandoned: [`Research on ${name} stopped`, "required_review"] }[run.status] || [`Researching ${name}`, "required_review"];
  document.title = `${title} — OAuth Atlas`;
  const steps = runRoute();
  run.steps.forEach((s) => steps.add(s));
  const live = run.status === "running";
  if (!live && store.get(LAST_RUN, null)?.id === id) store.set(LAST_RUN, null); // seen: no need to offer it again
  if (!live) steps.end(run.status === "succeeded" ? "done" : "failed");
  const took = run.finished_at ? elapsed(Date.parse(run.finished_at) - Date.parse(run.started_at)) : null;
  show(h("div", { class: "narrow stack" }, runHead(title, type),
    live ? h("p", { class: "lede", role: "status" }, "Still running. This page updates every few seconds.") : null,
    run.error_message ? notice("alert", forVisitors(run.error_code, run.error_message)) : null,
    run.result_slug ? h("div", { class: "actions" }, h("a", { class: "btn primary", href: `/g/${run.result_slug}` }, "Open the guide")) : null,
    steps.el,
    h("p", { class: "small muted" }, [took && `Took ${took}`, `${(run.tokens_input + run.tokens_output).toLocaleString()} tokens`, count(run.web_searches, "search").replace("searchs", "searches"), `${count(run.web_fetches, "page")} read`].filter(Boolean).join(", "), ". Reference: ", h("code", {}, run.trace_id))));
  if (!live) return;
  // New steps are added in place, so a reader's position is kept; the page is rebuilt once, at the end.
  const { signal } = state.page;
  const check = async () => {
    if (signal.aborted) return;
    const now = await api(`/api/runs/${encodeURIComponent(id)}`, { retries: 1 }).catch(() => null);
    if (signal.aborted) return;
    now?.steps.forEach((s) => steps.add(s));
    if (!now || now.status === "running") { setTimeout(check, 5000); return; }
    await render({ quiet: true });
    say($view.querySelector("h1")?.textContent || "The run has finished");
  };
  setTimeout(check, 5000);
}

// ---------- how it works, licence, privacy, disclaimer ----------
const bullets = (...items) => h("ul", { class: "bullets" }, items.map((x) => h("li", {}, x)));
function viewAbout(show) {
  document.title = "How it works — OAuth Atlas";
  const stage = (name, ...text) => h("li", { class: "stage" }, h("div", {}, h("h3", {}, name), h("p", {}, ...text)));
  show(h("div", { class: "narrow article" },
    h("h1", {}, "How it works"),
    h("p", { class: "lede" }, "Before your users can connect their accounts to your product, you need an OAuth app registered with that provider. Sometimes that takes ten minutes. Sometimes it means a security assessment and weeks of waiting. OAuth Atlas tells you which before you commit."),
    h("h2", {}, "How a guide is made"),
    h("p", {}, "One agent writes and a different one checks. Software, not an agent, decides what counts as evidence."),
    h("ol", { class: "stages" },
      stage("Research", "The researcher, an AI agent that can search and open web pages, reads the provider’s documentation, policy pages and developer forums. Each finding comes with an address and a quote."),
      stage("Grounding", "Software keeps a finding as grounded only if the agent really opened that page during this run."),
      stage("Live checks", "The prober, software with no AI, tests the provider’s site: its published OAuth settings, its sign-in address with a deliberately invalid client, and every console and documentation link."),
      stage("Writing", "The writer, called the maker, turns the evidence into a guide. Every fact that matters is a claim with a label."),
      stage("Evidence gate", "Software checks the structure, removes links no agent opened, and lowers the label of any claim its sources don’t support."),
      stage("Review", "The checker, a separate AI agent, reviews the draft against the evidence. It can lower a claim’s label but never raise it, and can send the draft back once."),
      stage("Publishing", "Each guide keeps its earlier versions.")),
    h("h2", {}, "The three evidence labels"),
    legend(),
    h("p", {}, "A live check proves that addresses and links work, not what the policy is. We prefer official sources and say so when a source is a community one. Review times are often uncertain, because providers rarely promise them."),
    h("h2", {}, "What agents can and can’t do"),
    h("p", {}, "Agents can show that a provider’s OAuth addresses exist and respond, and that the links work. They can draft review submissions, scope explanations and instructions for reviewers. They can’t create developer accounts, accept terms, verify a domain, pay for a plan or submit for review. Those need your identity, so every guide marks those steps “You”."),
    h("h2", {}, "Limits"),
    bullets("Provider policies change. Look at the verified date, and confirm with the provider when it matters.", "Times are ranges drawn from official statements and developer reports, not guarantees.", "Guides written by agents haven’t been reviewed by a person. Curated guides were spot-checked against their sources."),
  ));
}

// The LICENSE file, word for word (a test compares them).
const LICENCE_TEXT = [
  "This software, including its source code, object code, user interface, documentation, guides, structure, configuration, tests and all associated materials (together, the \"Software\"), is the proprietary property of Jayant Goswami (the \"Creator\").",
  "1. No licence is granted. The Software is not free or open-source software. Nothing in this repository, its visibility on GitHub or any other platform, or the hosted demonstration grants any licence or right to the Software, by implication, estoppel or otherwise. Versions of this repository published before 2.1.1 were offered under the MIT License; from 2.1.1 onwards this licence applies to the whole repository.",
  "2. Prohibited without permission. You may not copy, reproduce, modify, adapt, translate, create derivative works of, distribute, publish, sublicense, sell, rent, lease, host, offer as a service, reverse engineer, or otherwise use the Software or any part of it, in whole or in part, for any purpose, unless you have first received the Creator's explicit written permission under a separate written licence agreement for which the agreed fee has been paid.",
  "3. Permitted viewing. You may view the source code on GitHub and use the hosted demonstration at https://oauth-atlas.apps.jayantgoswami.com for personal evaluation only, subject to its usage limits, disclaimer and privacy notice. This does not permit copying or any other use in point 2.",
  "4. Third-party material. Third-party packages, quoted public documents, and the names, logos and trademarks of the providers listed remain under their own licences and terms, listed in SOURCES.md and public/logos/SOURCES.md. This licence does not claim ownership of them.",
  "5. No warranty. The Software is provided \"as is\", without warranty of any kind, express or implied, including merchantability, fitness for a particular purpose and non-infringement. In no event shall the Creator be liable for any claim, damages or other liability arising from or in connection with the Software or its use.",
  "6. Enforcement. Any use in breach of this licence is unauthorised and may infringe the Creator's copyright and other rights. Unauthorised copies must be deleted on request.",
  "To request a commercial licence or written permission, contact the Creator through https://jayantgoswami.com.",
];
const LEGAL = {
  "/licence": ["Licence", () => [
    h("p", { class: "lede" }, "Proprietary software. Copyright (c) 2026 Jayant Goswami. All rights reserved."),
    h("p", {}, "You may view the code and use this site for personal evaluation. Anything else needs written permission."),
    h("h2", {}, "Full terms"),
    ...LICENCE_TEXT.map((t) => h("p", {}, t))]],
  "/privacy": ["Privacy", () => [
    h("p", { class: "lede" }, "No accounts, cookies or ads. Nothing is sold."),
    h("h2", {}, "What is stored, and why"),
    bullets(
      "The provider name or link you ask about, to research it. Emails, phone numbers and similar details are removed before it’s saved. When live generation is on, it’s sent to Anthropic’s API. It stays beside the research run and isn’t deleted automatically.",
      "Your IP address is never stored. It’s replaced by a hashed visitor ID that changes every day, used to count daily runs and limit abuse. The ID is kept for 30 days in logs, and longer beside a research run or feedback.",
      "Feedback on a guide, to find guides that need checking again. It’s linked only to that daily ID and kept with the guide.",
      "Each visit: time, page, result, country and browser type, to keep the site working. Kept for 30 days."),
    h("h2", {}, "What stays in your browser"),
    h("p", {}, "Your step progress, your theme choice, the guides you’ve opened and the last guide you asked for, until you clear them."),
    h("h2", {}, "Visitor counts"),
    h("p", {}, "Cloudflare Web Analytics counts visits without cookies."),
    h("h2", {}, "What you can do"),
    h("p", {}, "Don’t type personal or confidential details.")]],
  "/disclaimer": ["Disclaimer", () => [
    h("h2", {}, "AI-generated content"),
    h("p", {}, "Guides are researched and checked by AI agents, and every claim is labelled with its evidence. Confirm with the provider before you submit an app for review."),
    h("h2", {}, "No affiliation"),
    h("p", {}, "OAuth Atlas isn’t affiliated with or endorsed by any provider listed. Product names and logos are trademarks of their owners."),
    h("h2", {}, "No warranty"),
    h("p", {}, "The site and its guides are provided “as is”, without warranty of any kind. The ", h("a", { href: "/licence" }, "licence"), " has the full terms.")]],
};
function viewLegal(path, show) {
  const [title, body] = LEGAL[path];
  document.title = `${title} — OAuth Atlas`;
  show(h("article", { class: "article narrow" }, h("h1", {}, title), ...body()));
}

// Footer: the version number only, as plain text. The exact build is in /api/health.
config().then((cfg) => {
  const el = document.getElementById("build");
  if (el && /^\d+\.\d+\.\d+$/.test(cfg.build?.version || "")) el.textContent = `v${cfg.build.version}`;
});
const year = document.getElementById("year");
if (year) year.textContent = String(new Date().getFullYear());
render();
