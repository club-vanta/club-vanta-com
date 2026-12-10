import { describe, expect, it } from "vitest";
import {
  handleAnotate,
  maskPhone,
  parseAnotateForm,
  SITEVERIFY_URL,
  verifyTurnstile,
  type AnotateDeps,
  type TurnstileDeps,
} from "../src/lib/anotate";

const META = "00000000-0000-4000-8000-000000000001";
const API = "https://api.example.test";
const VERIFY = "https://verify.example.test/siteverify";

function form(over: Record<string, string | null> = {}) {
  const base: Record<string, string | null> = {
    meetup_id: META,
    alias: "Luna",
    codigo: "+54",
    telefono: "11 1234-5678",
    referido: "",
    reglas: "on",
    mayor: "on",
    "cf-turnstile-response": "tok",
  };
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...over }))
    if (v !== null) f.set(k, v);
  return f;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Call {
  url: string;
  init: RequestInit | undefined;
}

type Respond = (signal: AbortSignal | undefined) => Promise<Response>;

/** A fake fetch that records every call and answers with `respond`. */
function fakeFetch(respond: Respond) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond(init?.signal ?? undefined);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

/** Never answers until the signal aborts, like a backend that hangs. */
const hang: Respond = (signal) =>
  new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

function turnstileDeps(
  respond: Respond,
  over: Partial<TurnstileDeps> = {},
): TurnstileDeps & { calls: Call[] } {
  const { calls, fetchImpl } = fakeFetch(respond);
  return {
    secret: "s3cret",
    hostnames: ["club-vanta.com", "www.club-vanta.com"],
    verifyUrl: VERIFY,
    fetchImpl,
    timeoutMs: 50,
    calls,
    ...over,
  };
}

const passes: Respond = async () =>
  json({ success: true, hostname: "club-vanta.com" });

function makeDeps(
  backend: Respond,
  over: {
    turnstile?: Respond;
    limit?: () => Promise<{ success: boolean }>;
    apiToken?: string | undefined;
  } = {},
) {
  const turnstile = turnstileDeps(over.turnstile ?? passes);
  const backendFetch = fakeFetch(backend);
  const logs: { event: string; data?: Record<string, string | number> }[] = [];
  const limits: string[] = [];
  const deps: AnotateDeps = {
    limiter: {
      limit: async ({ key }) => {
        limits.push(key);
        return (over.limit ?? (async () => ({ success: true })))();
      },
    },
    ip: "203.0.113.7",
    turnstile,
    apiUrl: API,
    apiToken: "apiToken" in over ? over.apiToken : "tok-e2e",
    fetchImpl: backendFetch.fetchImpl,
    timeoutMs: 50,
    log: (event, data) => logs.push({ event, data }),
  };
  return {
    deps,
    logs,
    limits,
    siteverify: turnstile.calls,
    backend: backendFetch.calls,
  };
}

describe("maskPhone", () => {
  it("keeps the first five and last four digits", () => {
    expect(maskPhone("+5491112345678")).toBe("+54911****5678");
  });
  it("masks short numbers but the last two", () => {
    expect(maskPhone("12345")).toBe("***45");
  });
  it("keeps the separators", () => {
    expect(maskPhone("+54 9 11 1234-5678")).toBe("+54 9 11 ****-5678");
  });
});

describe("parseAnotateForm", () => {
  it("builds the body with the country code and digits only", () => {
    expect(parseAnotateForm(form())).toEqual({
      ok: true,
      body: {
        meetup_id: META,
        alias: "Luna",
        phone: "+541112345678",
        referred_by: null,
        accepted_rules: true,
        confirmed_adult: true,
      },
    });
  });
  it("keeps the 0 and the 15 for the backend to normalize", () => {
    const r = parseAnotateForm(form({ telefono: "011 15 4444-5555" }));
    expect(r.ok && r.body.phone).toBe("+540111544445555");
  });
  it("uses a number that already has + and drops the code field", () => {
    const r = parseAnotateForm(form({ telefono: "+54 9 11 1234-5678" }));
    expect(r.ok && r.body.phone).toBe("+5491112345678");
  });
  it("accepts a code without + and dots or parentheses in the number", () => {
    const r = parseAnotateForm(
      form({ codigo: "54", telefono: "(11) 1234.5678" }),
    );
    expect(r.ok && r.body.phone).toBe("+541112345678");
  });
  it("trims the alias and keeps the referral", () => {
    const r = parseAnotateForm(form({ alias: "  Luna ", referido: " Sol " }));
    expect(r.ok && r.body.alias).toBe("Luna");
    expect(r.ok && r.body.referred_by).toBe("Sol");
  });
  it.each([
    [{ alias: "  " }, "alias"],
    [{ alias: null }, "alias"],
    [{ alias: "x".repeat(65) }, "alias"],
    [{ telefono: "llamame" }, "telefono"],
    [{ telefono: "12345" }, "telefono"],
    [{ telefono: null }, "telefono"],
    [{ codigo: "AR" }, "telefono"],
    [{ reglas: null }, "reglas"],
    [{ reglas: "yes" }, "reglas"],
    [{ mayor: null }, "mayor"],
    [{ referido: "x".repeat(201) }, "referido"],
    [{ meetup_id: "7" }, "alter"],
    [{ meetup_id: null }, "alter"],
  ])("rejects %o as %s", (over, error) => {
    expect(parseAnotateForm(form(over))).toEqual({ ok: false, error });
  });
});

describe("verifyTurnstile", () => {
  it("passes on success with a listed hostname", async () => {
    const deps = turnstileDeps(passes);
    expect(await verifyTurnstile("tok", "203.0.113.7", deps)).toBe(true);
  });
  it("sends secret, response and remoteip form-urlencoded", async () => {
    const deps = turnstileDeps(passes);
    await verifyTurnstile("tok", "203.0.113.7", deps);
    expect(deps.calls).toHaveLength(1);
    const { url, init } = deps.calls[0];
    expect(url).toBe(VERIFY);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "application/x-www-form-urlencoded",
    );
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("secret")).toBe("s3cret");
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });
  it("leaves remoteip out when the ip is unknown", async () => {
    const deps = turnstileDeps(passes);
    await verifyTurnstile("tok", null, deps);
    const body = new URLSearchParams(String(deps.calls[0].init?.body));
    expect(body.has("remoteip")).toBe(false);
  });
  it("fails for a hostname not in the list", async () => {
    const deps = turnstileDeps(async () =>
      json({ success: true, hostname: "evil.example" }),
    );
    expect(await verifyTurnstile("tok", null, deps)).toBe(false);
  });
  it("fails when siteverify says no", async () => {
    const deps = turnstileDeps(async () =>
      json({ success: false, "error-codes": ["invalid-input-response"] }),
    );
    expect(await verifyTurnstile("tok", null, deps)).toBe(false);
  });
  it.each<[string, Respond]>([
    [
      "HTTP 500",
      async () => json({ success: true, hostname: "club-vanta.com" }, 500),
    ],
    ["broken JSON", async () => new Response("{nope", { status: 200 })],
    ["a fetch that throws", async () => Promise.reject(new TypeError("net"))],
    ["a timeout", hang],
  ])("fails on %s", async (_, respond) => {
    const deps = turnstileDeps(respond);
    expect(await verifyTurnstile("tok", null, deps)).toBe(false);
  });
  it.each([
    ["empty", ""],
    ["longer than 2048", "x".repeat(2049)],
  ])("fails for an %s token without calling siteverify", async (_, token) => {
    const deps = turnstileDeps(passes);
    expect(await verifyTurnstile(token, null, deps)).toBe(false);
    expect(deps.calls).toHaveLength(0);
  });
});

describe("handleAnotate", () => {
  const accepted: Respond = async () => new Response(null, { status: 202 });

  function expectNoPrivateData(logs: unknown) {
    const text = JSON.stringify(logs);
    expect(text).not.toContain("Luna");
    expect(text).not.toContain("12345678");
    expect(text).not.toContain("tok-e2e");
  }

  it("stops at the limit before Turnstile and the backend", async () => {
    const t = makeDeps(accepted, { limit: async () => ({ success: false }) });
    expect(await handleAnotate(form(), t.deps)).toBe("/anotate?error=limite");
    expect(t.limits).toEqual(["anotate:203.0.113.7"]);
    expect(t.siteverify).toHaveLength(0);
    expect(t.backend).toHaveLength(0);
    expect(t.logs.map((l) => l.event)).toEqual(["anotate.rate_limited"]);
  });

  it("keys the limit on unknown without an ip", async () => {
    const t = makeDeps(accepted);
    await handleAnotate(form(), { ...t.deps, ip: null });
    expect(t.limits).toEqual(["anotate:unknown"]);
  });

  it("lets the request through when the limiter throws", async () => {
    const t = makeDeps(accepted, {
      limit: async () => Promise.reject(new Error("boom")),
    });
    expect(await handleAnotate(form(), t.deps)).toBe("/anotate/listo");
    expect(t.logs.map((l) => l.event)).toContain("anotate.limiter_error");
  });

  it("stops when Turnstile fails, before the backend", async () => {
    const t = makeDeps(accepted, {
      turnstile: async () => json({ success: false }),
    });
    expect(await handleAnotate(form(), t.deps)).toBe(
      "/anotate?error=turnstile",
    );
    expect(t.backend).toHaveLength(0);
    expect(t.logs.map((l) => l.event)).toEqual(["anotate.turnstile_failed"]);
  });

  it("checks Turnstile with the widget field", async () => {
    const t = makeDeps(accepted);
    await handleAnotate(form({ "cf-turnstile-response": null }), t.deps);
    expect(t.siteverify).toHaveLength(0);
  });

  it("stops on a bad field after Turnstile, before the backend", async () => {
    const t = makeDeps(accepted);
    expect(await handleAnotate(form({ alias: "" }), t.deps)).toBe(
      "/anotate?error=alias",
    );
    expect(t.siteverify).toHaveLength(1);
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([
      { event: "anotate.invalid_field", data: { field: "alias" } },
    ]);
  });

  it("without a token, ends in the error page and never calls the backend", async () => {
    const t = makeDeps(accepted, { apiToken: undefined });
    expect(await handleAnotate(form(), t.deps)).toBe("/anotate/error");
    expect(t.backend).toHaveLength(0);
    expect(t.logs.map((l) => l.event)).toEqual(["anotate.no_token"]);
  });

  it("an empty token counts as no token", async () => {
    const t = makeDeps(accepted, { apiToken: "" });
    expect(await handleAnotate(form(), t.deps)).toBe("/anotate/error");
    expect(t.backend).toHaveLength(0);
  });

  it("on 202, posts the body to the backend with the token", async () => {
    const t = makeDeps(accepted);
    expect(await handleAnotate(form(), t.deps)).toBe("/anotate/listo");
    expect(t.backend).toHaveLength(1);
    const { url, init } = t.backend[0];
    expect(url).toBe(`${API}/integrations/registrations`);
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer tok-e2e");
    expect(headers.get("Content-Type")).toBe("application/json");
    const parsed = parseAnotateForm(form());
    expect(parsed.ok && JSON.parse(String(init?.body))).toEqual(
      parsed.ok && parsed.body,
    );
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expectNoPrivateData(t.logs);
  });

  it.each<[string, Respond, string]>([
    [
      "409 registration_closed",
      async () => json({ detail: "registration_closed" }, 409),
      "/anotate/cerrado",
    ],
    [
      "another 409",
      async () => json({ detail: "otra_cosa" }, 409),
      "/anotate/error",
    ],
    [
      "422 invalid_phone",
      async () => json({ detail: "invalid_phone" }, 422),
      "/anotate?error=telefono",
    ],
    [
      "422 from FastAPI validation",
      async () =>
        json(
          { detail: [{ loc: ["body", "alias"], msg: "x", type: "y" }] },
          422,
        ),
      "/anotate/error",
    ],
    [
      "401",
      async () => json({ detail: "unauthorized" }, 401),
      "/anotate/error",
    ],
    ["403", async () => json({ detail: "forbidden" }, 403), "/anotate/error"],
    [
      "500",
      async () => new Response("oops", { status: 500 }),
      "/anotate/error",
    ],
    [
      "409 without JSON",
      async () => new Response("nope", { status: 409 }),
      "/anotate/error",
    ],
    [
      "a fetch that throws",
      async () => Promise.reject(new TypeError("net")),
      "/anotate/error",
    ],
    ["a timeout", hang, "/anotate/error"],
  ])("maps %s", async (_, backend, target) => {
    const t = makeDeps(backend);
    expect(await handleAnotate(form(), t.deps)).toBe(target);
    expectNoPrivateData(t.logs);
  });

  it("logs the status and the masked phone on a backend error", async () => {
    const t = makeDeps(async () => new Response("oops", { status: 500 }));
    await handleAnotate(form(), t.deps);
    expect(t.logs).toEqual([
      {
        event: "anotate.backend_status",
        data: { status: 500, phone: "+54111***5678" },
      },
    ]);
  });

  it("logs the masked phone when the backend is unreachable", async () => {
    const t = makeDeps(async () => Promise.reject(new TypeError("net")));
    await handleAnotate(form(), t.deps);
    expect(t.logs).toEqual([
      {
        event: "anotate.backend_unreachable",
        data: { phone: "+54111***5678" },
      },
    ]);
  });

  it("exports the real siteverify URL", () => {
    expect(SITEVERIFY_URL).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
  });
});
