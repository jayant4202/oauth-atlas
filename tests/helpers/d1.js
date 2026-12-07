// Minimal Cloudflare D1 shim over node:sqlite, so repository SQL and migrations run for real in tests.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

class Stmt {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...p) { return new Stmt(this.db, this.sql, p.map((v) => (v === undefined ? null : v))); }
  async first() { const r = this.db.prepare(this.sql).get(...this.params); return r ? { ...r } : null; }
  async all() { return { results: this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r })), success: true }; }
  async run() { const info = this.db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: info.changes } }; }
  _exec() { return /\bRETURNING\b/i.test(this.sql) || /^\s*SELECT/i.test(this.sql) ? this.db.prepare(this.sql).all(...this.params) : this.db.prepare(this.sql).run(...this.params); }
}

export function makeD1({ seed = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON;");
  for (const f of readdirSync(root + "migrations").filter((x) => x.endsWith(".sql")).sort()) db.exec(readFileSync(root + "migrations/" + f, "utf8"));
  if (seed) db.exec(readFileSync(root + "seed/seed.sql", "utf8"));
  return {
    raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => s._exec()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
