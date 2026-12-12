// Types for the parts of the Workers runtime the site uses. The full runtime
// types (`wrangler types`) clash with the DOM types Astro components need.

declare module "cloudflare:workers" {
  /**
   * Vars and bindings from wrangler.jsonc (top level, `previews`, or
   * `env.e2e` in e2e builds), plus the secrets loaded with
   * `wrangler secret put` in production (infra/README.md).
   */
  export const env: {
    ALTERS_API_URL: string;
    ALTERS_FRESH_SECONDS: string;
    /** Public sitekey of the /anotate Turnstile widget. */
    TURNSTILE_SITE_KEY: string;
    /** Hostnames siteverify may report, separated by commas. */
    TURNSTILE_HOSTNAMES: string;
    /**
     * Secret in production, absent until it is loaded; the public test
     * secret in Previews and e2e.
     */
    TURNSTILE_SECRET_KEY?: string;
    /** Backend API token, secret only in production; absent in Previews. */
    ALTERS_API_TOKEN?: string;
    /** "true" only in pull request Previews, which have no API token. */
    ANOTATE_PREVIEW?: string;
    /** Fake siteverify of the e2e build, used only when it is local. */
    TURNSTILE_VERIFY_URL?: string;
    /** Rate limit of POST /api/anotate. */
    ANOTATE_RATE_LIMITER: {
      limit(options: { key: string }): Promise<{ success: boolean }>;
    };
  };
}

interface CacheStorage {
  /** The Workers default cache. */
  readonly default: Cache;
}
