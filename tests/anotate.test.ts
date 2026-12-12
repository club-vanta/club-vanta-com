import { describe, expect, it } from "vitest";
import {
  handleAnotate,
  limitKey,
  maskPhone,
  maskTelegram,
  MAX_BODY_BYTES,
  normalizeTelegram,
  parseAnotateForm,
  SITEVERIFY_URL,
  verifyTurnstile,
  type AnotateDeps,
  type LogLevel,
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
    telegram: "@Luna_Tg",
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

/** The POST a browser sends for `f`: form-urlencoded, with its length. */
function post(f: FormData, headers: Record<string, string> = {}): Request {
  const body = new URLSearchParams(
    [...f.entries()].map(([k, v]) => [k, String(v)]),
  ).toString();
  return new Request("https://club-vanta.com/api/anotate", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": String(new TextEncoder().encode(body).length),
      ...headers,
    },
    body,
  });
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
): TurnstileDeps & { secret: string; calls: Call[] } {
  const { calls, fetchImpl } = fakeFetch(respond);
  return {
    secret: "s3cret",
    hostnames: ["club-vanta.com", "www.club-vanta.com"],
    verifyUrl: VERIFY,
    fetchImpl,
    timeoutMs: 50,
    calls,
  };
}

const passes: Respond = async () =>
  json({ success: true, hostname: "club-vanta.com" });

interface Log {
  level: LogLevel;
  event: string;
  data?: Record<string, string | number>;
}

function makeDeps(
  backend: Respond,
  over: {
    turnstile?: Respond;
    secret?: string | undefined;
    limit?: () => Promise<{ success: boolean }>;
    apiToken?: string | undefined;
    preview?: boolean;
  } = {},
) {
  const turnstile: TurnstileDeps & { calls: Call[] } = turnstileDeps(
    over.turnstile ?? passes,
  );
  if ("secret" in over) turnstile.secret = over.secret;
  const backendFetch = fakeFetch(backend);
  const logs: Log[] = [];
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
    preview: over.preview ?? false,
    fetchImpl: backendFetch.fetchImpl,
    timeoutMs: 50,
    log: (level, event, data) =>
      logs.push(data === undefined ? { level, event } : { level, event, data }),
  };
  return {
    deps,
    logs,
    limits,
    siteverify: turnstile.calls,
    backend: backendFetch.calls,
  };
}

/** Where handleAnotate sends the person, or the status it answers with. */
async function submit(
  request: Request,
  deps: AnotateDeps,
): Promise<string | number> {
  const result = await handleAnotate(request, deps);
  return result.status === 303 ? result.location : result.status;
}

describe("maskPhone", () => {
  it("keeps the country code and the last four digits", () => {
    expect(maskPhone("+5491112345678", "54")).toBe("+54*******5678");
  });
  it("keeps only the last four digits without a known country code", () => {
    expect(maskPhone("+5491112345678", null)).toBe("+*********5678");
  });
  it("ignores a country code the number does not start with", () => {
    expect(maskPhone("+5491112345678", "598")).toBe("+*********5678");
  });
  it("masks short numbers but the last two", () => {
    expect(maskPhone("12345", null)).toBe("***45");
  });
  it("keeps the separators", () => {
    expect(maskPhone("+54 9 11 1234-5678", "54")).toBe("+54 * ** ****-5678");
  });
  it.each(
    [10, 11, 12, 13].flatMap((total) =>
      ["1", "54", "598", null].map((code) => [total, code] as const),
    ),
  )("masks a %i digit number with code %s", (total, code) => {
    const prefix = code ?? "";
    const rest = "9".repeat(total - prefix.length - 4);
    const masked = maskPhone(`+${prefix}${rest}5678`, code);
    const hidden = masked.split("*").length - 1;
    expect(hidden).toBeGreaterThanOrEqual(total - 4 - prefix.length);
    expect(masked.endsWith("5678")).toBe(true);
  });
});

describe("normalizeTelegram", () => {
  it.each([
    ["luna_tg", "luna_tg"],
    ["@Luna_Tg", "luna_tg"],
    ["  @luna_tg  ", "luna_tg"],
    ["t.me/luna_tg", "luna_tg"],
    ["https://t.me/Luna_Tg", "luna_tg"],
    ["HTTP://T.ME/luna_tg", "luna_tg"],
    ["1luna", "1luna"],
    ["a".repeat(32), "a".repeat(32)],
  ])("keeps %s as %s", (raw, username) => {
    expect(normalizeTelegram(raw)).toBe(username);
  });
  it.each([
    "",
    "@",
    "luna",
    "a".repeat(33),
    "luna tg",
    "luna-tg",
    "lúna_tg",
    "\u212aaaaa",
    "luna.tg",
    "t.me/",
    "@@luna_tg",
  ])("rejects %j, as the backend does", (raw) => {
    expect(normalizeTelegram(raw)).toBeNull();
  });
});

describe("maskTelegram", () => {
  it("keeps the first and last characters, like the backend", () => {
    expect(maskTelegram("luna_tg")).toBe("l*****g");
  });
});

describe("limitKey", () => {
  it("keys an IPv4 address on the whole address", () => {
    expect(limitKey("203.0.113.7")).toBe("anotate:203.0.113.7");
  });
  it("keys an unknown address on unknown", () => {
    expect(limitKey(null)).toBe("anotate:unknown");
  });
  it.each([
    ["2001:db8:85a3:1:abcd:ef01:2345:6789", "2001:db8:85a3:1"],
    ["2001:DB8:85A3:0001::1", "2001:db8:85a3:1"],
    ["2001:db8::1", "2001:db8:0:0"],
    ["::1", "0:0:0:0"],
    ["2001:db8:85a3:1::ffff:1.2.3.4", "2001:db8:85a3:1"],
  ])("keys the IPv6 address %s on its /64 %s", (ip, prefix) => {
    expect(limitKey(ip)).toBe(`anotate:${prefix}::/64`);
  });
  it("gives two addresses of the same /64 the same key", () => {
    expect(limitKey("2001:db8:1:2::a")).toBe(limitKey("2001:db8:1:2:ffff::b"));
  });
});

describe("parseAnotateForm", () => {
  it("builds the body with the country code and digits only", () => {
    expect(parseAnotateForm(form())).toEqual({
      ok: true,
      countryCode: "54",
      body: {
        meetup_id: META,
        alias: "Luna",
        phone: "+541112345678",
        telegram_username: "luna_tg",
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
    const r = parseAnotateForm(
      form({ codigo: "AR", telefono: "+54 9 11 1234-5678" }),
    );
    expect(r.ok && r.body.phone).toBe("+5491112345678");
    expect(r.ok && r.countryCode).toBeNull();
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
    [{ codigo: "AR" }, "codigo"],
    [{ codigo: "" }, "codigo"],
    [{ codigo: "+12345" }, "codigo"],
    [{ telegram: "luna" }, "telegram"],
    [{ telegram: "luna tg" }, "telegram"],
    [{ telegram: "" }, "telegram"],
    [{ telegram: null }, "telegram"],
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
    expect(await verifyTurnstile("tok", "203.0.113.7", deps)).toEqual({
      success: true,
    });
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
    expect(await verifyTurnstile("tok", null, deps)).toEqual({
      success: false,
      reason: "hostname",
    });
  });
  it("fails with the error codes when siteverify says no", async () => {
    const deps = turnstileDeps(async () =>
      json({
        success: false,
        "error-codes": ["invalid-input-response", "timeout-or-duplicate"],
      }),
    );
    expect(await verifyTurnstile("tok", null, deps)).toEqual({
      success: false,
      reason: "invalid-input-response,timeout-or-duplicate",
    });
  });
  it("keeps only well-formed error codes", async () => {
    const deps = turnstileDeps(async () =>
      json({ success: false, "error-codes": ["Luna 11 1234", 7, "bad-x"] }),
    );
    expect(await verifyTurnstile("tok", null, deps)).toEqual({
      success: false,
      reason: "bad-x",
    });
  });
  it.each<[string, Respond, string]>([
    [
      "HTTP 500",
      async () => json({ success: true, hostname: "club-vanta.com" }, 500),
      "status_500",
    ],
    [
      "broken JSON",
      async () => new Response("{nope", { status: 200 }),
      "unreachable",
    ],
    [
      "a fetch that throws",
      async () => Promise.reject(new TypeError("net")),
      "unreachable",
    ],
    ["a timeout", hang, "unreachable"],
    ["no error codes", async () => json({ success: false }), "rejected"],
  ])("fails on %s", async (_, respond, reason) => {
    const deps = turnstileDeps(respond);
    expect(await verifyTurnstile("tok", null, deps)).toEqual({
      success: false,
      reason,
    });
  });
  it.each([
    ["empty", ""],
    ["longer than 2048", "x".repeat(2049)],
  ])("fails for an %s token without calling siteverify", async (_, token) => {
    const deps = turnstileDeps(passes);
    expect(await verifyTurnstile(token, null, deps)).toEqual({
      success: false,
      reason: "token_shape",
    });
    expect(deps.calls).toHaveLength(0);
  });
});

describe("handleAnotate", () => {
  const accepted: Respond = async () => new Response(null, { status: 202 });

  function expectNoPrivateData(logs: unknown) {
    const text = JSON.stringify(logs);
    expect(text).not.toContain("Luna");
    expect(text).not.toContain("12345678");
    expect(text).not.toContain("luna_tg");
    expect(text).not.toContain("tok-e2e");
  }

  it("stops at the limit before Turnstile and the backend", async () => {
    const t = makeDeps(accepted, { limit: async () => ({ success: false }) });
    expect(await submit(post(form()), t.deps)).toBe("/anotate?error=limite");
    expect(t.limits).toEqual(["anotate:203.0.113.7"]);
    expect(t.siteverify).toHaveLength(0);
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([{ level: "info", event: "anotate.rate_limited" }]);
  });

  it("checks the limit before reading the body", async () => {
    const t = makeDeps(accepted, { limit: async () => ({ success: false }) });
    const request = post(form());
    expect(await submit(request, t.deps)).toBe("/anotate?error=limite");
    expect(request.bodyUsed).toBe(false);
  });

  it("keys the limit on unknown without an ip", async () => {
    const t = makeDeps(accepted);
    await submit(post(form()), { ...t.deps, ip: null });
    expect(t.limits).toEqual(["anotate:unknown"]);
  });

  it("keys the limit on the /64 of an IPv6 address", async () => {
    const t = makeDeps(accepted);
    await submit(post(form()), { ...t.deps, ip: "2001:db8:1:2::abcd" });
    expect(t.limits).toEqual(["anotate:2001:db8:1:2::/64"]);
  });

  it("lets the request through when the limiter throws, logging an error", async () => {
    const t = makeDeps(accepted, {
      limit: async () => Promise.reject(new Error("boom")),
    });
    expect(await submit(post(form()), t.deps)).toBe("/anotate/listo");
    expect(t.logs).toContainEqual({
      level: "error",
      event: "anotate.limiter_error",
    });
  });

  it(`answers 413 to a body over ${MAX_BODY_BYTES} bytes without reading it`, async () => {
    const t = makeDeps(accepted);
    const request = post(form({ referido: "x".repeat(MAX_BODY_BYTES) }));
    expect(await submit(request, t.deps)).toBe(413);
    expect(request.bodyUsed).toBe(false);
    expect(t.siteverify).toHaveLength(0);
    expect(t.backend).toHaveLength(0);
  });

  it("answers 411 to a body without Content-Length", async () => {
    const t = makeDeps(accepted);
    const request = post(form());
    request.headers.delete("Content-Length");
    expect(await submit(request, t.deps)).toBe(411);
    expect(request.bodyUsed).toBe(false);
  });

  it("sends a body that is not a form back to the form", async () => {
    const t = makeDeps(accepted);
    const request = new Request("https://club-vanta.com/api/anotate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": "2" },
      body: "{}",
    });
    expect(await submit(request, t.deps)).toBe("/anotate?error=alter");
    expect(t.backend).toHaveLength(0);
  });

  it("stops when Turnstile fails, before the backend, logging the reason", async () => {
    const t = makeDeps(accepted, {
      turnstile: async () =>
        json({ success: false, "error-codes": ["invalid-input-response"] }),
    });
    expect(await submit(post(form()), t.deps)).toBe("/anotate?error=turnstile");
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([
      {
        level: "info",
        event: "anotate.turnstile_failed",
        data: { reason: "invalid-input-response" },
      },
    ]);
  });

  it("checks Turnstile with the widget field", async () => {
    const t = makeDeps(accepted);
    await submit(post(form({ "cf-turnstile-response": null })), t.deps);
    expect(t.siteverify).toHaveLength(0);
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
  ])(
    "with the Turnstile secret %s, ends in the error page without siteverify",
    async (_, secret) => {
      const t = makeDeps(accepted, { secret });
      expect(await submit(post(form()), t.deps)).toBe("/anotate/error");
      expect(t.siteverify).toHaveLength(0);
      expect(t.backend).toHaveLength(0);
      expect(t.logs).toEqual([
        { level: "error", event: "anotate.no_turnstile_secret" },
      ]);
    },
  );

  it("stops on a bad field after Turnstile, before the backend", async () => {
    const t = makeDeps(accepted);
    expect(await submit(post(form({ alias: "" })), t.deps)).toBe(
      "/anotate?error=alias",
    );
    expect(t.siteverify).toHaveLength(1);
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([
      {
        level: "info",
        event: "anotate.invalid_field",
        data: { field: "alias" },
      },
    ]);
  });

  it("without a token in production, logs an error and never calls the backend", async () => {
    const t = makeDeps(accepted, { apiToken: undefined });
    expect(await submit(post(form()), t.deps)).toBe("/anotate/error");
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([{ level: "error", event: "anotate.no_token" }]);
  });

  it("without a token in a Preview, logs it as expected", async () => {
    const t = makeDeps(accepted, { apiToken: undefined, preview: true });
    expect(await submit(post(form()), t.deps)).toBe("/anotate/error");
    expect(t.backend).toHaveLength(0);
    expect(t.logs).toEqual([{ level: "info", event: "anotate.no_token" }]);
  });

  it("an empty token counts as no token", async () => {
    const t = makeDeps(accepted, { apiToken: "" });
    expect(await submit(post(form()), t.deps)).toBe("/anotate/error");
    expect(t.backend).toHaveLength(0);
  });

  it("on 202, posts the body to the backend with the token", async () => {
    const t = makeDeps(accepted);
    expect(await submit(post(form()), t.deps)).toBe("/anotate/listo");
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

  it.each<[string, Respond, string, LogLevel]>([
    [
      "409 registration_closed",
      async () => json({ detail: "registration_closed" }, 409),
      "/anotate/cerrado",
      "info",
    ],
    [
      "another 409",
      async () => json({ detail: "otra_cosa" }, 409),
      "/anotate/error",
      "info",
    ],
    [
      "422 invalid_phone",
      async () => json({ detail: "invalid_phone" }, 422),
      "/anotate?error=telefono",
      "info",
    ],
    [
      "422 invalid_telegram",
      async () => json({ detail: "invalid_telegram" }, 422),
      "/anotate?error=telegram",
      "info",
    ],
    [
      "422 from FastAPI validation",
      async () =>
        json(
          { detail: [{ loc: ["body", "alias"], msg: "x", type: "y" }] },
          422,
        ),
      "/anotate/error",
      "info",
    ],
    [
      "401",
      async () => json({ detail: "unauthorized" }, 401),
      "/anotate/error",
      "error",
    ],
    [
      "403",
      async () => json({ detail: "forbidden" }, 403),
      "/anotate/error",
      "error",
    ],
    [
      "500",
      async () => new Response("oops", { status: 500 }),
      "/anotate/error",
      "error",
    ],
    [
      "503",
      async () => new Response("oops", { status: 503 }),
      "/anotate/error",
      "error",
    ],
    [
      "409 without JSON",
      async () => new Response("nope", { status: 409 }),
      "/anotate/error",
      "info",
    ],
    [
      "a fetch that throws",
      async () => Promise.reject(new TypeError("net")),
      "/anotate/error",
      "error",
    ],
    ["a timeout", hang, "/anotate/error", "error"],
  ])("maps %s", async (_, backend, target, level) => {
    const t = makeDeps(backend);
    expect(await submit(post(form()), t.deps)).toBe(target);
    expect(t.logs.map((l) => l.level)).toEqual([level]);
    expectNoPrivateData(t.logs);
  });

  it("logs the status and the masked phone and Telegram on a backend error", async () => {
    const t = makeDeps(async () => new Response("oops", { status: 500 }));
    await submit(post(form()), t.deps);
    expect(t.logs).toEqual([
      {
        level: "error",
        event: "anotate.backend_status",
        data: { status: 500, phone: "+54******5678", telegram: "l*****g" },
      },
    ]);
  });

  it("logs the masked phone and Telegram when the backend is unreachable", async () => {
    const t = makeDeps(async () => Promise.reject(new TypeError("net")));
    await submit(post(form()), t.deps);
    expect(t.logs).toEqual([
      {
        level: "error",
        event: "anotate.backend_unreachable",
        data: { phone: "+54******5678", telegram: "l*****g" },
      },
    ]);
  });

  it("exports the real siteverify URL", () => {
    expect(SITEVERIFY_URL).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
  });
});
