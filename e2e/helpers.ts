import {
  expect,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { BACKEND_URL } from "./fixtures.mjs";

const SITE_URL = "http://127.0.0.1:4321";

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

export type RegistrationMode =
  "accept" | "closed" | "invalid-phone" | "invalid-telegram" | "down";
export type TurnstileMode = "pass" | "fail";

/** Switches what the fake `POST /integrations/registrations` answers. */
export async function setRegistrationMode(
  request: APIRequestContext,
  mode: RegistrationMode,
) {
  const response = await request.post(`${BACKEND_URL}/__registration/${mode}`);
  expect(response.ok()).toBe(true);
}

/** Switches what the fake Turnstile siteverify answers. */
export async function setTurnstileMode(
  request: APIRequestContext,
  mode: TurnstileMode,
) {
  const response = await request.post(`${BACKEND_URL}/__turnstile/${mode}`);
  expect(response.ok()).toBe(true);
}

/** The last request the fake backend got for a registration, or null. */
export async function lastRegistration(request: APIRequestContext): Promise<{
  authorization: string | null;
  body: unknown;
} | null> {
  const response = await request.get(`${BACKEND_URL}/__last-registration`);
  expect(response.ok()).toBe(true);
  return response.json();
}

/**
 * Posts the /anotate form straight to the Worker, from `ip`, and returns
 * where it redirects. The Origin header is the site's own: without it,
 * Astro's checkOrigin answers 403.
 */
export async function postAnotate(
  request: APIRequestContext,
  fields: Record<string, string>,
  ip: string,
  origin = SITE_URL,
): Promise<{ status: number; location: string | null }> {
  const response = await request.post("/api/anotate", {
    form: fields,
    headers: { Origin: origin, "CF-Connecting-IP": ip },
    maxRedirects: 0,
  });
  return {
    status: response.status(),
    location: response.headers()["location"] ?? null,
  };
}

/**
 * A client IP of its own for a test. POST /api/anotate allows 3 requests a
 * minute per IP, and the same tests run for each project and each repeat,
 * so the IP depends on all three.
 */
export function testIp(info: TestInfo, n: number): string {
  const project = info.project.name === "mobile" ? 2 : 1;
  return `10.${project}.${info.repeatEachIndex * 4 + info.retry}.${n}`;
}
