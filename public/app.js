// OAuth Atlas front end. Vanilla JS, no dependencies, no innerHTML: every piece of text (including
// everything agents wrote) is inserted with textContent, and links are limited to https URLs.

const $view = document.getElementById("view");
/** Replaces the main view; nested arrays from conditional sections are flattened and empties skipped. */
const show = (...kids) => $view.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const state = { config: null, library: null };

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
function safeHref(v) {
  const s = String(v);
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
}
const ext = (url, text) => safeHref(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text || hostOf(url)) : h("span", {}, text || "");
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
function toast(msg) { const t = h("div", { class: "toast", role: "status" }, msg); document.body.append(t); setTimeout(() => t.remove(), 2200); }
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- formatting ----------
const LEVEL = { easy: "Easy", moderate: "Moderate", hard: "Hard", very_hard: "Very hard" };
const GATE = {
  self_serve: "Self-serve — no provider review",
  optional_review: "Review only to be listed",
  required_review: "Provider review required",
  security_assessment: "Review + security assessment",
  partner_approval: "Partner approval for API access",
};
const OWNER = { agent: "🤖 Agent can do", you: "🧑 You", provider: "🏢 Provider" };
const EV = {
  tested: ["✓ tested", "Shown by a live check an agent ran against the provider."],
  sourced: ["◆ sourced", "Stated in a cited page the research agent retrieved."],
  uncertain: ["? uncertain", "Inferred, community-only, conflicting or estimated. Confirm before relying on it."],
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
const levelBadge = (lvl, score) => h("span", { class: `badge lvl-${lvl}` }, `${LEVEL[lvl] || lvl}${score ? ` · ${score}/5` : ""}`);
const evBadge = (status) => h("span", { class: `ev ev-${status}`, title: EV[status]?.[1] || "" }, EV[status]?.[0] || status);

// ---------- API (timeouts, retries, offline) ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);
let lastFromOffline = false;

/**
 * JSON fetch with a timeout. GETs are retried twice with backoff on network errors and transient
 * statuses, so a flaky mobile connection doesn't produce an error page on the first blip.
 */
async function api(path, opts = {}) {
  const method = (opts.method || "GET").toUpperCase();
  const attempts = method === "GET" ? 3 : 1;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(600 * i * i);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 15000);
    try {
      const res = await fetch(path, { ...opts, signal: ctrl.signal, headers: { accept: "application/json", ...(opts.body ? { "content-type": "application/json" } : {}) } });
      lastFromOffline = res.headers.get("x-oa-offline") === "1";
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastErr = Object.assign(new Error(data?.error?.message || `Request failed (${res.status})`), { status: res.status, code: data?.error?.code, retryable: RETRYABLE.has(res.status) });
      if (!lastErr.retryable || data?.error?.code === "offline") break;
    } catch (e) {
      lastErr = Object.assign(new Error(navigator.onLine === false ? "You’re offline. Reconnect and try again." : e.name === "AbortError" ? "The server took too long to respond. Your connection may be slow." : "Couldn’t reach the server. Check your connection."), { code: "network", retryable: true });
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}
async function config() { return (state.config ||= await api("/api/config").catch(() => ({ generation: { enabled: false, reason: "unreachable" } }))); }

// ---------- connectivity banner + offline support ----------
const $net = document.getElementById("netbar");
function updateNet() {
  const offline = navigator.onLine === false;
  $net.hidden = !offline;
  $net.textContent = offline ? "You’re offline. Guides you’ve opened before still work; generating new guides needs a connection." : "";
}
window.addEventListener("online", () => { updateNet(); toast("Back online"); });
window.addEventListener("offline", updateNet);
updateNet();
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => { /* optional enhancement */ }));
}

/** Full-page error with a retry button (used for any view that failed to load). */
function errorView(e, retry) {
  return h("div", { class: "empty" },
    h("h1", {}, e.code === "network" || e.code === "offline" ? "Connection problem" : "Something went wrong"),
    h("p", { class: "error" }, e.message),
    h("div", { class: "row center" },
      retry ? h("button", { class: "btn btn-primary", type: "button", onclick: retry }, "Try again") : null,
      h("a", { class: "btn", href: "/" }, "Back to the library")));
}
const skeleton = (n = 6) => h("div", { class: "grid", "aria-busy": "true", "aria-label": "Loading" }, ...Array.from({ length: n }, () => h("div", { class: "card skel" }, h("div", { class: "skel-line w60" }), h("div", { class: "skel-line" }), h("div", { class: "skel-line w80" }))));
async function library(force = false) { if (!state.library || force) state.library = (await api("/api/guides")).guides; return state.library; }

// ---------- router ----------
function navigate(path, replace = false) {
  if (replace) history.replaceState({}, "", path); else history.pushState({}, "", path);
  render();
}
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-nav], a[href^='/']");
  if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || e.shiftKey || a.getAttribute("href").endsWith(".md")) return;
  e.preventDefault();
  navigate(a.getAttribute("href"));
});
window.addEventListener("popstate", render);

async function render(opts = {}) {
  const quiet = opts.quiet === true; // background refresh: no loading placeholder, keep scroll and focus
  const path = location.pathname;
  for (const a of document.querySelectorAll("nav a")) a.toggleAttribute("aria-current", a.getAttribute("href") === path || (path.startsWith("/g/") && a.getAttribute("href") === "/"));
  document.querySelectorAll("nav a[aria-current]").forEach((a) => a.setAttribute("aria-current", "page"));
  if (!quiet) show(path === "/" ? skeleton() : h("p", { class: "muted", "aria-busy": "true" }, "Loading…"));
  try {
    if (path === "/") await viewHome();
    else if (path.startsWith("/g/")) await viewGuide(decodeURIComponent(path.slice(3)));
    else if (path === "/new") await viewNew();
    else if (path.startsWith("/runs/")) await viewRun(path.slice(6));
    else if (path === "/about") viewAbout();
    else show(h("div", { class: "empty" }, h("h1", {}, "Page not found"), h("a", { class: "btn", href: "/" }, "Back to the library")));
  } catch (e) {
    show(errorView(e, () => render()));
  }
  if (quiet) return;
  $view.focus({ preventScroll: true });
  if (!location.hash) window.scrollTo(0, 0);
}

// ---------- Home / library ----------
async function viewHome() {
  document.title = "OAuth Atlas — how hard is it to ship an OAuth app?";
  const [guides, cfg] = await Promise.all([library(), config()]);
  const params = new URLSearchParams(location.search);
  let filter = params.get("level") || "all";
  let q = params.get("q") || "";

  const input = h("input", { type: "search", placeholder: "Search an app, or paste its website (e.g. asana.com)", "aria-label": "App name or website", value: q, maxlength: cfg.maxQueryLength || 120, autocomplete: "off" });
  const grid = h("div", { class: "grid" });
  const status = h("p", { class: "hint", "aria-live": "polite" });
  const genBtn = h("button", { class: "btn btn-primary", type: "submit" }, "Generate a guide");

  const draw = () => {
    const needle = q.trim().toLowerCase();
    const list = guides.filter((g) => (filter === "all" || g.difficulty === filter) && (!needle || g.name.toLowerCase().includes(needle) || g.slug.includes(needle.replace(/[^a-z0-9]+/g, "-")) || (g.website || "").includes(needle)));
    grid.replaceChildren(...list.map(card));
    if (needle && !list.length) {
      status.replaceChildren(`No guide for “${q.trim()}” yet. `, cfg.generation?.enabled ? "Agents can research it now (about 2–4 minutes)." : "Live generation is off on this deployment.");
    } else status.textContent = `${list.length} of ${guides.length} guides`;
  };
  input.addEventListener("input", () => { q = input.value; draw(); });

  const form = h("form", { class: "search", role: "search", onsubmit: (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    const exact = guides.find((g) => g.name.toLowerCase() === val.toLowerCase() || g.slug === val.toLowerCase());
    if (exact) return navigate(`/g/${exact.slug}`);
    navigate(`/new?q=${encodeURIComponent(val)}`);
  } }, input, genBtn);

  const chips = h("div", { class: "chips", role: "group", "aria-label": "Filter by difficulty" },
    ...["all", "easy", "moderate", "hard", "very_hard"].map((lvl) => h("button", {
      class: "chip", type: "button", "aria-pressed": String(filter === lvl),
      onclick: (e) => { filter = lvl; chips.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false")); e.currentTarget.setAttribute("aria-pressed", "true"); draw(); },
    }, lvl === "all" ? "All" : LEVEL[lvl])));

  show(
    h("h1", {}, "Know what it takes to ship an OAuth app before you start."),
    h("p", { class: "lede" }, "Your users can’t connect an app until you have an OAuth app with that provider, and some providers make you wait weeks for approval. Each guide tells you how hard it is, how long it takes, what can block you, and what an agent can do for you. Every claim is labelled tested, sourced or uncertain."),
    form,
    h("p", { class: "hint" }, "Not in the library? Submit the name or website and agents will research the provider, test its OAuth endpoints and write a guide in a few minutes."),
    h("div", { class: "row small muted" }, "Evidence key:", evBadge("tested"), evBadge("sourced"), evBadge("uncertain")),
    chips, status, grid,
  );
  draw();
}

function card(g) {
  return h("a", { class: "card app-card", href: `/g/${g.slug}` },
    h("div", { class: "row between" }, h("h3", {}, g.name), levelBadge(g.difficulty, g.difficulty_score)),
    h("p", {}, g.summary || ""),
    h("div", { class: "meta-row" },
      h("span", { class: "pill" }, `⏱ ${range(g.hands_on_hours_min, g.hands_on_hours_max, "h")} hands-on`),
      h("span", { class: "pill" }, g.wait_days_max ? `⏳ ${waitLabel(g.wait_days_min, g.wait_days_max)} wait` : "⏳ No approval wait"),
      h("span", { class: "pill" }, GATE[g.gate_type]?.split(" — ")[0] || g.gate_type)),
    h("div", { class: "meta-row muted" },
      `${g.claims_tested} tested · ${g.claims_sourced} sourced · ${g.claims_uncertain} uncertain · verified ${g.last_verified}${g.origin === "generated" ? " · agent-generated" : ""}`));
}

// ---------- Guide ----------
async function viewGuide(slug) {
  const ver = new URLSearchParams(location.search).get("version");
  const data = await api(`/api/guides/${encodeURIComponent(slug)}${ver ? `?version=${encodeURIComponent(ver)}` : ""}`).catch((e) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (!data) {
    show(h("div", { class: "empty" }, h("h1", {}, "No guide for this app yet"),
      h("p", {}, "Agents can research it now."), h("a", { class: "btn btn-primary", href: `/new?q=${encodeURIComponent(slug.replace(/-/g, " "))}` }, "Generate this guide")));
    return;
  }
  const offlineCopy = lastFromOffline;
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
      const b = evBadge(c.status);
      b.textContent = `${EV[c.status][0]} ${c.id}`;
      b.title = `${c.text}${c.note ? ` — ${c.note}` : ""}`;
      return h("a", { href: `#claim-${c.id}`, class: "ev-link" }, b);
    }));
  };

  const meter = (score) => h("div", { class: `meter lvl-text-${g.difficulty.level}` }, ...[1, 2, 3, 4, 5].map((i) => h("span", { class: i <= score ? "on" : "" })));
  const stat = (label, value, note, extra) => h("div", { class: "card stat" }, h("div", { class: "label" }, label), h("div", { class: "value" }, value), extra || null, h("div", { class: "note" }, note));

  const totalSteps = g.phases.reduce((n, p) => n + p.steps.length, 0);
  const progressText = h("span", { class: "progress" });
  const updateProgress = () => { progressText.textContent = `${[...done].length}/${totalSteps} steps done (saved in this browser)`; };

  const shareUrl = `${location.origin}/g/${slug}`;
  const toolbar = h("div", { class: "toolbar" },
    h("button", { class: "btn", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(shareUrl); toast("Link copied"); } catch { toast(shareUrl); } } }, "🔗 Copy link"),
    h("a", { class: "btn", href: `/g/${slug}.md`, target: "_blank", rel: "noopener" }, "⬇ Markdown"),
    h("button", { class: "btn", type: "button", onclick: async () => {
      try { const md = await (await fetch(`/g/${slug}.md`)).text(); await navigator.clipboard.writeText(md); toast("Markdown copied: paste it into a ticket, PR or agent"); } catch { toast("Copy failed"); }
    } }, "📋 Copy as Markdown"),
    h("button", { class: "btn", type: "button", onclick: () => window.print() }, "🖨 Print / PDF"),
    h("a", { class: "btn", href: `/new?q=${encodeURIComponent(g.app.name)}&force=1` }, "↻ Re-research"));

  const phases = g.phases.map((p) => h("section", { class: "phase" },
    h("div", { class: "phase-head" }, h("h3", {}, p.name), h("span", { class: "muted small" }, p.goal)),
    h("ol", { class: "steps" }, ...p.steps.map((s) => {
      const key = `${p.id}:${s.id}`;
      const li = h("li", { class: `step${done.has(key) ? " done" : ""}` });
      const box = h("input", { type: "checkbox", "aria-label": `Mark done: ${s.title}`, checked: done.has(key) || null, onchange: () => {
        if (box.checked) done.add(key); else done.delete(key);
        li.classList.toggle("done", box.checked);
        store.set(progressKey, [...done]); updateProgress();
      } });
      li.append(box, h("div", {},
        h("div", { class: "step-title" }, s.title),
        h("div", { class: "step-detail" }, s.detail),
        h("div", { class: "row small" },
          h("span", { class: `owner-${s.owner}` }, OWNER[s.owner] || s.owner),
          h("span", { class: "muted" }, `· ${s.effort}`),
          s.url ? ext(s.url, `Open ${hostOf(s.url)} ↗`) : null,
          refBadges(s.claim_ids))));
      return li;
    }))));
  updateProgress();

  const ev = { tested: 0, sourced: 0, uncertain: 0 };
  g.claims.forEach((c) => ev[c.status]++);
  const generated = g.meta?.origin === "generated";

  show(
    h("p", { class: "small" }, h("a", { href: "/" }, "← Library")),
    offlineCopy ? h("div", { class: "callout warn" }, "You’re viewing a copy saved on this device because the network is unavailable or slow. It may be out of date.") : null,
    h("div", { class: "guide-head" },
      h("div", {}, h("h1", {}, `${g.app.name}: OAuth app setup and approval`),
        h("p", { class: "meta-line small muted" }, ...[
          g.app.website ? ext(g.app.website, hostOf(g.app.website)) : null,
          g.app.category || null,
          `version ${data.version}`,
          `last verified ${g.meta?.last_verified}`,
          generated ? "generated live by agents" : "curated and spot-checked",
        ].filter(Boolean).flatMap((x, i) => (i ? [h("span", { class: "sep", "aria-hidden": "true" }, " · "), x] : [x])))),
      levelBadge(g.difficulty.level, g.difficulty.score)),
    h("p", { class: "lede mt" }, g.summary),
    toolbar,
    h("div", { class: "glance" },
      stat("Difficulty", LEVEL[g.difficulty.level], g.difficulty.rationale, meter(g.difficulty.score)),
      stat("Your hands-on time", range(g.time.hands_on.min_hours, g.time.hands_on.max_hours, "hours"), g.time.hands_on.note),
      stat("Waiting on the provider", waitLabel(g.time.approval_wait.min_days, g.time.approval_wait.max_days), g.time.approval_wait.note),
      stat("Approval gate", GATE[g.gate.type] || g.gate.type, `${g.gate.description}${g.gate.needed_when ? ` Needed when: ${g.gate.needed_when}` : ""}`)),
    h("div", { class: "callout" }, h("strong", {}, "Total to production: "), g.time.total_to_production),
    h("div", { class: `callout${g.managed_option.available === "yes" ? "" : " warn"}` },
      h("strong", {}, g.managed_option.available === "yes" ? "You can start without your own app. " : g.managed_option.available === "no" ? "You need your own app. " : "Shared/managed app availability unknown. "),
      g.managed_option.note),
    h("div", { class: "row small muted" }, "Evidence in this guide:", evBadge("tested"), String(ev.tested), evBadge("sourced"), String(ev.sourced), evBadge("uncertain"), String(ev.uncertain),
      h("a", { href: "#evidence" }, "See every claim")),

    h("h2", {}, "Step-by-step path"),
    h("div", { class: "row" }, progressText),
    ...phases,

    g.requirements?.length ? [h("h2", {}, "Requirements"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Requirement"), h("th", {}, "Needed for"), h("th", {}, "Detail"))),
      h("tbody", {}, ...g.requirements.map((r) => h("tr", {}, h("td", {}, h("strong", {}, r.item)), h("td", {}, h("span", { class: "pill" }, r.required_for)), h("td", {}, r.detail, " ", refBadges(r.claim_ids)))))))] : null,

    g.scopes?.tiers?.length ? [h("h2", {}, "Scopes and what they trigger"), h("p", {}, g.scopes.notes), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Tier"), h("th", {}, "Examples"), h("th", {}, "Review impact"))),
      h("tbody", {}, ...g.scopes.tiers.map((t) => h("tr", {}, h("td", {}, h("strong", {}, t.tier)), h("td", {}, ...t.examples.map((x, i) => [i ? ", " : "", h("code", {}, x)])), h("td", {}, t.review_impact))))))] : null,

    g.nuances?.length ? [h("h2", {}, "Nuances that change your plan"), ...g.nuances.map((n) => h("details", {}, h("summary", {}, n.title, " ", refBadges(n.claim_ids)), h("p", {}, n.detail)))] : null,

    g.blockers?.length ? [h("h2", {}, "If you get stuck"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Symptom"), h("th", {}, "Likely cause"), h("th", {}, "What to do"))),
      h("tbody", {}, ...g.blockers.map((b) => h("tr", {}, h("td", {}, b.symptom), h("td", {}, b.cause), h("td", {}, b.fix, " ", refBadges(b.claim_ids)))))))] : null,

    h("h2", {}, "What an agent can do for you, and where you take over"),
    h("div", { class: "two" },
      h("div", { class: "card" }, h("h3", { class: "mt0" }, "🤖 An agent can"), h("ul", { class: "plain" }, ...g.agent_assist.can_do.map((x) => h("li", {}, x)))),
      h("div", { class: "card" }, h("h3", { class: "mt0" }, "🧑 You must"), h("ul", { class: "plain" }, ...g.agent_assist.you_must.map((x) => h("li", {}, x))))),
    ...(g.agent_assist.drafts || []).map((d) => h("details", {}, h("summary", {}, `Agent-prepared draft: ${d.title}`),
      h("pre", { class: "draft" }, d.content),
      h("button", { class: "btn", type: "button", onclick: async () => { try { await navigator.clipboard.writeText(d.content); toast("Draft copied"); } catch { toast("Copy failed"); } } }, "Copy draft"))),

    h("h2", { id: "evidence" }, "Evidence: what we tested, what sources say, what’s uncertain"),
    h("p", { class: "muted small" }, "Tested = a live HTTP check an agent ran (it proves endpoints and links work, not policy). Sourced = stated in a page the research agent retrieved. Uncertain = inferred, community-only, conflicting or an estimate."),
    h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Claim"), h("th", {}, "Status"), h("th", {}, "Sources"), h("th", {}, "Note"))),
      h("tbody", {}, ...g.claims.map((c) => h("tr", { id: `claim-${c.id}` },
        h("td", {}, h("code", {}, c.id), " ", c.text), h("td", {}, evBadge(c.status)),
        h("td", {}, ...c.source_ids.map((id) => sources.get(id)).filter(Boolean).map((s, i) => [i ? " " : "", s.kind === "probe" ? h("span", { title: s.url }, `${s.id} (live check)`) : ext(s.url, `${s.id} · ${hostOf(s.url)}`)])),
        h("td", { class: "small muted" }, c.note || "")))))),

    g.probes?.length ? [h("h3", {}, "Live checks run by the Prober agent"), h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Check"), h("th", {}, "Target"), h("th", {}, "Result"), h("th", {}, "When"))),
      h("tbody", {}, ...g.probes.map((p) => h("tr", {}, h("td", {}, h("code", {}, p.check)), h("td", { class: "break" }, p.target), h("td", {}, h("span", { class: `ev ev-${p.outcome === "pass" ? "tested" : p.outcome === "fail" ? "uncertain" : "sourced"}` }, p.outcome), " ", p.result), h("td", { class: "small muted" }, (p.at || "").slice(0, 16).replace("T", " ")))))))] : null,

    g.oauth_metadata ? h("details", {}, h("summary", {}, "OAuth metadata the Prober found"), h("pre", { class: "draft" }, JSON.stringify(g.oauth_metadata, null, 2))) : null,

    h("h3", {}, "Sources"),
    h("ul", { class: "plain small" }, ...g.sources.filter((s) => s.kind !== "probe").map((s) => h("li", {}, h("code", {}, s.id), " ", ext(s.url, s.title), h("span", { class: "muted" }, ` · ${s.kind.replace("_", " ")}${s.retrieved_at ? ` · retrieved ${s.retrieved_at}` : ""}`)))),

    (g.review?.open_issues?.length || g.open_questions?.length) ? h("div", { class: "callout warn" },
      h("strong", {}, "Open questions and Checker notes"),
      h("ul", { class: "plain small" }, ...(g.open_questions || []).map((q) => h("li", {}, q)), ...(g.review?.open_issues || []).map((i) => h("li", {}, `(${i.severity}) ${i.problem}`)))) : null,
    g.review?.summary ? h("p", { class: "small muted" }, `Checker verdict: ${g.review.verdict}. ${g.review.summary}`) : null,

    h("div", { class: "card feedback mt" },
      h("strong", {}, "Was this guide right for you?"), " ",
      ...["helpful", "outdated", "wrong", "missing"].map((kind) => h("button", { class: "btn fb", type: "button", onclick: async (e) => {
        try { await api(`/api/guides/${slug}/feedback`, { method: "POST", body: JSON.stringify({ kind }) }); toast("Thanks: feedback recorded"); e.currentTarget.disabled = true; } catch (err) { toast(err.message); }
      } }, { helpful: "👍 Helpful", outdated: "🕰 Outdated", wrong: "✗ Something’s wrong", missing: "➕ Missing info" }[kind]))),

    data.versions?.length > 1 ? h("p", { class: "small muted" }, "Versions: ", ...data.versions.map((v, i) => [i ? " · " : "", h("a", { href: `/g/${slug}?version=${v.version}` }, `v${v.version} (${v.origin}, ${v.created_at.slice(0, 10)})`)])) : null,
  );
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}

// ---------- Live generation ----------
async function viewNew() {
  document.title = "Generate a guide — OAuth Atlas";
  const cfg = await config();
  const params = new URLSearchParams(location.search);
  const input = h("input", { type: "text", placeholder: "App name or website, e.g. Airtable or airtable.com", "aria-label": "App name or website", value: params.get("q") || "", maxlength: cfg.maxQueryLength || 120, autocomplete: "off", required: true });
  const force = params.get("force") === "1";
  const btn = h("button", { class: "btn btn-primary", type: "submit" }, "Research and write the guide");
  const out = h("div");
  let tsWidget = null;
  const enabled = cfg.generation?.enabled;

  const form = h("form", { class: "search", onsubmit: (e) => { e.preventDefault(); start(); } }, input, btn);
  show(
    h("h1", {}, "Generate a guide for any app"),
    h("p", { class: "lede" }, "Six steps run in order: a Researcher agent reads the provider’s docs and forums, a Prober runs live checks against its OAuth endpoints, a Writer drafts the guide, an evidence gate removes unsupported claims, and an independent Checker reviews it before it’s published. You’ll see each step as it happens."),
    enabled ? null : h("div", { class: "callout warn" }, cfg.generation?.reason === "not_configured" ? "Live generation isn’t configured on this deployment yet (no model API key). The library still works." : "Live generation is switched off right now. The library still works."),
    form,
    h("p", { class: "hint" }, `Takes about 2–4 minutes. ${cfg.generation?.perVisitorPerDay ? `Limit: ${cfg.generation.perVisitorPerDay} guides per visitor per day.` : ""} Existing guides open instantly${force ? "; this run will re-research and publish a new version" : ""}.`),
    out);
  if (!enabled) btn.disabled = true;
  if (enabled && cfg.generation.turnstileSiteKey) tsWidget = await mountTurnstile(form, cfg.generation.turnstileSiteKey);
  if (enabled && params.get("q") && !tsWidget) start();

  async function start() {
    const query = input.value.trim();
    if (!query) return;
    if (navigator.onLine === false) { out.replaceChildren(h("p", { class: "error" }, "You’re offline. Generating a guide needs a connection.")); return; }
    btn.disabled = true;
    const timeline = h("ol", { class: "timeline", "aria-label": "Agent progress" });
    const statusLine = h("p", { class: "muted", role: "status" }, "Starting…");
    out.replaceChildren(statusLine, timeline);
    const rows = new Map();
    const t0 = Date.now();
    let runId = null;
    let finished = false;
    const tick = setInterval(() => { if (statusLine.dataset.live) statusLine.textContent = `${statusLine.dataset.live} · ${Math.round((Date.now() - t0) / 1000)}s`; }, 1000);

    const fail = (message, { retryable = false, refunded = false } = {}) => {
      finished = true;
      delete statusLine.dataset.live;
      statusLine.replaceChildren(h("span", {},
        h("span", { class: "error" }, message),
        refunded ? h("span", { class: "muted" }, " This didn’t count toward your daily limit.") : null,
        " ",
        retryable ? h("button", { class: "btn btn-sm", type: "button", onclick: () => start() }, "Try again") : null,
        runId ? [" ", h("a", { href: `/runs/${runId}` }, "View run log")] : null));
    };
    const succeed = (slug) => { finished = true; state.library = null; toast("Guide published"); navigate(`/g/${slug}`, true); };
    const onEvent = (event, data) => {
      if (event === "run") { runId = data.run_id; statusLine.dataset.live = `Agents are working · run ${data.run_id.slice(4, 12)}`; }
      if (event === "step") upsertStep(timeline, rows, data);
      if (event === "done") succeed(data.slug);
      if (event === "error") fail(`The agents couldn’t finish: ${data.message}`, data);
    };

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ query, force, turnstileToken: tsWidget?.token() || undefined }),
      });
      const type = res.headers.get("content-type") || "";
      if (type.includes("application/json")) {
        const data = await res.json().catch(() => ({}));
        if (data.cached) { finished = true; navigate(`/g/${data.slug}`); return; }
        const retryAfter = Number(res.headers.get("retry-after")) || 0;
        return fail(data?.error?.message || `Request failed (${res.status})`, { retryable: res.status >= 500 || (res.status === 429 && retryAfter > 0 && retryAfter <= 120) });
      }
      if (!res.ok || !res.body) return fail(`Request failed (${res.status})`, { retryable: true });
      statusLine.dataset.live = "Agents are working";
      await readSse(res.body, onEvent, { idleMs: 45000 });
    } catch {
      // Stream dropped (flaky network, sleep, proxy timeout): fall through to status polling.
    } finally {
      if (!finished && runId) await pollRun(runId, statusLine, timeline, rows, { succeed, fail });
      else if (!finished) fail("Lost the connection before the run started. Check your connection and try again.", { retryable: true });
      clearInterval(tick);
      btn.disabled = false;
      tsWidget?.reset();
    }
  }
}

/** After a dropped stream, follow the run through GET /api/runs/:id until it finishes. */
async function pollRun(runId, statusLine, timeline, rows, { succeed, fail }) {
  statusLine.dataset.live = "Connection interrupted, checking on the agents";
  for (let i = 0; i < 60; i++) {
    await sleep(i < 5 ? 3000 : 6000);
    let run;
    try { run = await api(`/api/runs/${runId}`, { timeoutMs: 10000 }); } catch { continue; }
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
  const icon = { started: "…", done: "✓", failed: "✗" }[s.status];
  const detail = s.detail?.issues?.length ? h("ul", { class: "plain small" }, ...s.detail.issues.slice(0, 5).map((i) => h("li", {}, `(${i.severity}) ${i.problem}`))) : null;
  const changes = s.detail?.changes?.length ? h("ul", { class: "plain small muted" }, ...s.detail.changes.slice(0, 5).map((c) => h("li", {}, c))) : null;
  row.replaceChildren(h("span", { class: "dot", "aria-hidden": "true" }, icon),
    h("div", {}, h("div", { class: "who" }, `${s.agent} · ${s.phase.replace("_", " ")}`), h("div", {}, s.message), detail, changes),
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
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let event = "message", data = "";
      for (const line of chunk.split("\n")) {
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
    s.onload = () => {
      const id = window.turnstile.render(box, { sitekey: siteKey });
      resolve({ token: () => window.turnstile.getResponse(id), reset: () => window.turnstile.reset(id) });
    };
    s.onerror = () => resolve(null);
    document.head.append(s);
  });
}

// ---------- Run log ----------
async function viewRun(id) {
  const run = await api(`/api/runs/${encodeURIComponent(id)}`);
  document.title = `Run ${id} — OAuth Atlas`;
  const timeline = h("ol", { class: "timeline" });
  const rows = new Map();
  run.steps.forEach((s) => upsertStep(timeline, rows, s));
  show(h("h1", {}, `Agent run for “${run.target_slug}”`),
    h("p", { class: "muted" }, `Status: ${run.status}${run.error_message ? ` (${run.error_message})` : ""} · trace ${run.trace_id} · ${run.tokens_input + run.tokens_output} tokens · ${run.web_searches} searches · ${run.web_fetches} fetches`),
    run.result_slug ? h("p", {}, h("a", { class: "btn btn-primary", href: `/g/${run.result_slug}` }, "Open the guide")) : null,
    run.status === "running" ? h("p", { class: "muted small", role: "status" }, "Still running. This page refreshes every few seconds.") : null,
    timeline);
  if (run.status === "running") {
    setTimeout(() => { if (location.pathname === `/runs/${id}`) render({ quiet: true }); }, 5000);
  }
}

// ---------- About ----------
function viewAbout() {
  document.title = "How it works — OAuth Atlas";
  const li = (t, d) => h("li", {}, h("strong", {}, t), " — ", d);
  show(
    h("h1", {}, "How OAuth Atlas works"),
    h("p", { class: "lede" }, "Before your users can connect an app to your agent, you need an OAuth app registered with that provider. Sometimes that takes ten minutes; sometimes it means a security assessment and weeks of waiting. OAuth Atlas tells you which before you commit."),
    h("h2", {}, "The agent pipeline"),
    h("ol", {},
      li("Researcher", "an LLM agent with web search and fetch. It reads the provider’s docs, policy pages and developer forums, and returns findings, each with a URL and a quote."),
      li("Grounding check (code)", "marks a finding as grounded only if the agent actually retrieved that URL in this run."),
      li("Prober (code, no LLM)", "runs live HTTP checks: OAuth/OIDC discovery documents, the authorize endpoint with a deliberately invalid client, and every cited console and doc link."),
      li("Writer (maker)", "turns evidence into a guide with a fixed structure. Every fact that matters is a claim, labelled tested, sourced or uncertain."),
      li("Evidence gate (code)", "validates the structure, removes links no agent retrieved, and downgrades any claim its sources don’t support."),
      li("Checker", "an independent LLM review of the draft against the evidence. It can only lower a claim’s status, never raise it, and it can send the draft back for one revision."),
      li("Publish", "each guide is versioned, so regenerating keeps history.")),
    h("h2", {}, "What agents can and can’t test"),
    h("p", {}, "Agents can prove a provider’s OAuth endpoints exist and behave, and that the links work. They can draft review submissions, scope justifications and reviewer instructions. They can’t create developer accounts, accept terms, verify a domain, pay for a plan or submit for review. Those need your identity, so every guide marks those steps “🧑 You”."),
    h("h2", {}, "Reading the evidence labels"),
    h("ul", {}, h("li", {}, evBadge("tested"), " a live check showed it."), h("li", {}, evBadge("sourced"), " a retrieved page states it. Official sources are preferred, and community sources are labelled."), h("li", {}, evBadge("uncertain"), " inferred, community-only, conflicting or an estimate. Review timelines are often in this group because providers rarely publish SLAs.")),
    h("h2", {}, "Limits"),
    h("ul", {}, h("li", {}, "Provider policies change. Check the “last verified” date and re-research when it matters."), h("li", {}, "Time estimates are ranges drawn from official statements and developer reports, not guarantees."), h("li", {}, "Agent-generated guides haven’t been reviewed by a person. Curated guides were spot-checked against sources. See the repository’s docs/VERIFICATION.md.")),
  );
}

render();
