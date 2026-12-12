import { expect, type APIRequestContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { BACKEND_URL } from "./fixtures.mjs";

/** Switches the fake backend to a scenario from e2e/fixtures.mjs. */
export async function setScenario(request: APIRequestContext, name: string) {
  const response = await request.post(`${BACKEND_URL}/__scenario/${name}`);
  expect(response.ok()).toBe(true);
}

/** Where the Turnstile script and iframe come from (Cloudflare's code). */
const TURNSTILE_ORIGIN = "challenges.cloudflare.com";

/**
 * Collects console errors and uncaught exceptions from the page. Console
 * messages from the Turnstile widget are left out: Cloudflare's script logs
 * its own errors, which the site does not control.
 */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (
      m.location().url.includes(TURNSTILE_ORIGIN) ||
      m.text().includes(TURNSTILE_ORIGIN)
    )
      return;
    errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/**
 * Fails on axe violations with impact `serious` or `critical`. `exclude`
 * skips third-party markup the site cannot fix (the Turnstile iframe).
 */
export async function expectNoSeriousA11y(page: Page, exclude: string[] = []) {
  const builder = new AxeBuilder({ page });
  for (const selector of exclude) builder.exclude(selector);
  const { violations } = await builder.analyze();
  const serious = violations.filter(
    (v) => v.impact === "serious" || v.impact === "critical",
  );
  expect(
    serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`),
  ).toEqual([]);
}
