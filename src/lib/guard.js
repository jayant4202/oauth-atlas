// Abuse and cost controls: visitor pseudonyms, rate limits, daily spend ceiling, Turnstile.
// Everything fails closed: if a counter can't be read, the costly action does not run.

import { pseudonymize } from "./pii.js";

const day = () => new Date().toISOString().slice(0, 10);
const minute = () => new Date().toISOString().slice(0, 16);

let hmacKey = null;
let hmacRaw = null;
async function visitorKey(env) {
  if (!env.VISITOR_HASH_KEY) return undefined; // falls back to the per-isolate ephemeral key
  if (hmacRaw !== env.VISITOR_HASH_KEY) {
    hmacRaw = env.VISITOR_HASH_KEY;
    hmacKey = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.VISITOR_HASH_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  }
  return hmacKey;
}

/**
 * The address a visitor is counted by. One IPv6 customer gets at least a /64 (the first four groups), so
 * counting single IPv6 addresses would let one person appear as any number of visitors.
 */
export function visitorAddress(ip) {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [left, right] = ip.toLowerCase().split("::");
  const a = left ? left.split(":") : [], b = right ? right.split(":") : [];
  const all = right === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return `${all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * Daily-rotating pseudonym for a visitor: HMAC(key, date | ip). The raw IP is never stored or
 * logged, and pseudonyms can't be linked across days.
 */
export async function visitorHash(request, env) {
  const ip = visitorAddress(request.headers.get("cf-connecting-ip") || "unknown");
  return pseudonymize(`${day()}|${ip}`, await visitorKey(env));
}

export async function checkApiRate(repo, cfg, visitor) {
  try {
    const n = await repo.increment(`api:min:${minute()}:v:${visitor}`, 120);
    return n <= cfg.apiRequestsPerVisitorPerMinute;
  } catch {
    return true; // reads stay available if the counter store hiccups; costly actions use reserveRun()
  }
}

/** Reserves one generation run against the global and per-visitor daily limits. */
export async function reserveRun(repo, cfg, visitor) {
  const g = `run:day:${day()}:global`;
  const v = `run:day:${day()}:v:${visitor}`;
  try {
    const gn = await repo.increment(g, 2 * 86400);
    if (gn > cfg.runsPerDayGlobal) {
      await repo.decrement(g);
      return { ok: false, code: "daily_limit", message: "Today's guide-generation budget is used up. Please come back tomorrow, or browse the library." };
    }
    const vn = await repo.increment(v, 2 * 86400);
    if (vn > cfg.runsPerVisitorPerDay) {
      await repo.decrement(v);
      await repo.decrement(g);
      return { ok: false, code: "visitor_limit", message: `You've generated ${cfg.runsPerVisitorPerDay} guides today. Please come back tomorrow.` };
    }
    return { ok: true };
  } catch {
    return { ok: false, code: "limiter_unavailable", message: "Generation is temporarily unavailable." };
  }
}

/**
 * Gives a reserved run back (global and per-visitor) when it failed for a reason that wasn't the
 * visitor's doing (model outage, bad key, our own error). Best effort: never throws.
 */
export async function releaseRun(repo, visitor) {
  try {
    await repo.decrement(`run:day:${day()}:v:${visitor}`);
    await repo.decrement(`run:day:${day()}:global`);
    return true;
  } catch {
    return false;
  }
}

export async function verifyTurnstile(env, cfg, token, ip, fetchImpl = fetch) {
  if (!cfg.requireTurnstile) return true;
  if (!env.TURNSTILE_SECRET || typeof token !== "string" || token.length > 2048 || !token) return false;
  try {
    const body = new FormData();
    body.append("secret", env.TURNSTILE_SECRET);
    body.append("response", token);
    if (ip) body.append("remoteip", ip);
    const r = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    const data = await r.json();
    return data.success === true;
  } catch {
    return false;
  }
}
