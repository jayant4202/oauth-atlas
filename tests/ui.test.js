// Static checks on the browser bundle (it has no build step of its own, so syntax errors would only
// show up in a browser).
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ASSETS } from "../src/generated/assets.js";

const appJs = fileURLToPath(new URL("../public/app.js", import.meta.url));

describe("TC-UI: front-end bundle", () => {
  it("TC-UI-01 public/app.js parses", () => {
    const r = spawnSync(process.execPath, ["--check", appJs], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("TC-UI-02 index.html references content-hashed assets (cache busting)", () => {
    const html = ASSETS["/index.html"].body;
    expect(html).toMatch(/src="\/app\.js\?v=[\w-]{10}"/);
    expect(html).toMatch(/href="\/styles\.css\?v=[\w-]{10}"/);
  });

  it("TC-UI-03 the UI never writes HTML strings into the DOM", () => {
    const src = readFileSync(appJs, "utf8");
    expect(src).not.toMatch(/\.innerHTML\s*=|insertAdjacentHTML|document\.write\(/);
  });
});
