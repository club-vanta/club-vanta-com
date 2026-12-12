import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Guards on wrangler.jsonc that a typo would break silently: a Preview
// that can reach the backend, a production Worker that accepts Turnstile
// test tokens, or rate limit counters shared between configs.

/** JSONC to JSON: drops comments and trailing commas, never inside strings. */
function stripJsonc(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      const start = i;
      i += 1;
      while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      i += 1;
      out += text.slice(start, i);
    } else if (text.startsWith("//", i)) {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (text.startsWith("/*", i)) {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (char === ",") {
      const rest = text.slice(i + 1).match(/^\s*([}\]])?/);
      if (!rest?.[1]) out += char;
      i += 1;
    } else {
      out += char;
      i += 1;
    }
  }
  return out;
}

interface RateLimit {
  name: string;
  namespace_id: string;
  simple: { limit: number; period: number };
}

interface Block {
  vars: Record<string, string>;
  ratelimits: RateLimit[];
}

const config = JSON.parse(
  stripJsonc(readFileSync("wrangler.jsonc", "utf8")),
) as Block & { previews: Block; env: { e2e: Block } };

describe("stripJsonc", () => {
  it("keeps // inside strings and drops comments and trailing commas", () => {
    expect(
      JSON.parse(
        stripJsonc('{ "a": "https://x", // c\n "b": [1, /* c */ 2,], }'),
      ),
    ).toEqual({ a: "https://x", b: [1, 2] });
  });
});

describe("wrangler.jsonc", () => {
  it("gives Previews no backend token", () => {
    expect(config.previews.vars).not.toHaveProperty("ALTERS_API_TOKEN");
  });

  it("marks only Previews as a preview", () => {
    expect(config.previews.vars.ANOTATE_PREVIEW).toBe("true");
    expect(config.vars).not.toHaveProperty("ANOTATE_PREVIEW");
    expect(config.env.e2e.vars).not.toHaveProperty("ANOTATE_PREVIEW");
  });

  it("never accepts the test hostname in production", () => {
    const hostnames = config.vars.TURNSTILE_HOSTNAMES.split(",").map((h) =>
      h.trim(),
    );
    expect(hostnames).not.toContain("example.com");
    expect(hostnames).toEqual(["club-vanta.com", "www.club-vanta.com"]);
  });

  it("keeps Turnstile secrets out of the production vars", () => {
    expect(config.vars).not.toHaveProperty("TURNSTILE_SECRET_KEY");
    expect(config.vars).not.toHaveProperty("ALTERS_API_TOKEN");
  });

  it.each([
    ["production", () => config.ratelimits, "1001"],
    ["previews", () => config.previews.ratelimits, "1002"],
    ["e2e", () => config.env.e2e.ratelimits, "1003"],
  ])(
    "gives the %s limiter its own namespace, as the plan's contract says",
    (_, ratelimits, namespace) => {
      expect(ratelimits()).toEqual([
        {
          name: "ANOTATE_RATE_LIMITER",
          namespace_id: namespace,
          simple: { limit: 3, period: 60 },
        },
      ]);
    },
  );
});
