import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { handleAnotate, SITEVERIFY_URL } from "../../lib/anotate";
import { isLocalApi } from "../../lib/get-alters";

// POST of the /anotate form. Only POST is exported: a GET gets Astro's
// default answer. Astro already rejects a form POST from another origin
// with 403 (security.checkOrigin, on by default), so it stays untouched.

const TIMEOUT_MS = 5000;

// The deps call `deps.fetchImpl(...)`, which passes `deps` as `this`, and
// the Workers fetch then throws "Illegal invocation". A wrapper keeps the
// global as `this`.
const fetchImpl: typeof fetch = (input, init) => fetch(input, init);

/** The fake siteverify of the e2e build is used only when it is local. */
function verifyUrl(): string {
  const url = env.TURNSTILE_VERIFY_URL;
  return url && isLocalApi(url) ? url : SITEVERIFY_URL;
}

export const POST: APIRoute = async (context) => {
  const { request } = context;
  const result = await handleAnotate(request, {
    limiter: env.ANOTATE_RATE_LIMITER,
    ip: request.headers.get("CF-Connecting-IP"),
    turnstile: {
      secret: env.TURNSTILE_SECRET_KEY,
      hostnames: env.TURNSTILE_HOSTNAMES.split(",")
        .map((h) => h.trim())
        .filter((h) => h !== ""),
      verifyUrl: verifyUrl(),
      fetchImpl,
      timeoutMs: TIMEOUT_MS,
    },
    apiUrl: env.ALTERS_API_URL,
    apiToken: env.ALTERS_API_TOKEN,
    preview: env.ANOTATE_PREVIEW === "true",
    fetchImpl,
    timeoutMs: TIMEOUT_MS,
    log: (level, event, data) =>
      (level === "error" ? console.error : console.log)(event, data ?? {}),
  });
  return result.status === 303
    ? context.redirect(result.location, 303)
    : new Response(null, { status: result.status });
};
