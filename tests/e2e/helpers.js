import { expect } from "@playwright/test";

export const ROUTES = ["/", "/g/github", "/g/google-gmail", "/g/zoom", "/new", "/about", "/licence", "/privacy", "/disclaimer"];

/**
 * Collects console errors, uncaught page errors and CSP violations for a page. Call `assertClean()`
 * at the end of a test. Errors the test provokes on purpose can be allowed with `allow`.
 */
export function watch(page, { allow = [] } = {}) {
  const problems = [];
  const allowed = (t) => allow.some((re) => re.test(t));
  page.on("console", (m) => { if (m.type() === "error" && !allowed(m.text())) problems.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => { if (!allowed(e.message)) problems.push(`pageerror: ${e.message}`); });
  page.on("requestfailed", (r) => {
    const f = r.failure()?.errorText || "";
    if (!allowed(r.url()) && !/aborted|cancel/i.test(f)) problems.push(`requestfailed: ${r.url()} ${f}`);
  });
  return {
    problems,
    assertClean: () => expect(problems, problems.join("\n")).toEqual([]),
  };
}

export async function noHorizontalOverflow(page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `page is ${sw}px wide in a ${cw}px viewport`).toBeLessThanOrEqual(cw + 1);
}

/** JSON response helper for route mocks. */
export const jsonBody = (data, status = 200, headers = {}) => ({ status, contentType: "application/json", headers, body: JSON.stringify(data) });
