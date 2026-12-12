// The /anotate form: someone without a mazmo account asks to come to the
// open alter. The Worker checks the rate limit, the size of the body,
// Turnstile and the shape of the fields, in that order, and only then
// calls the backend with the club's API token. The backend normalizes the
// phone and the Telegram username and owns every rule about the alter; the
// Worker only maps its answer to a page.

import type { components } from "../api/types";

export type AnotateError =
  | "alias"
  | "telefono"
  | "codigo"
  | "telegram"
  | "reglas"
  | "mayor"
  | "referido"
  | "alter"
  | "turnstile"
  | "limite";

export type AnotateRedirect =
  | "/anotate/listo"
  | "/anotate/cerrado"
  | "/anotate/error"
  | `/anotate?error=${AnotateError}`;

/**
 * What the endpoint answers: a 303 to a page, or 411 and 413 for a body
 * without a length or too large to read.
 */
export type AnotateResult =
  { status: 303; location: AnotateRedirect } | { status: 411 | 413 };

/** Body of `POST /integrations/registrations` in the backend. */
export type RegistrationBody =
  components["schemas"]["RegistrationCreateRequest"];

export const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Largest form body the Worker reads. The fields add up to about 2.5 KB
 * with the longest Turnstile token, so 8 KB leaves room for encoding.
 */
export const MAX_BODY_BYTES = 8192;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY_CODE = /^\+?\d{1,4}$/;
const PHONE = /^\+?\d{6,15}$/;
const PHONE_SEPARATORS = /[\s\-.()]/g;
const MAX_ALIAS = 64;
const MAX_REFERRAL = 200;
const MAX_TURNSTILE_TOKEN = 2048;
const ERROR_CODE = /^[a-z0-9-]{1,64}$/;
// Telegram's own rules (account.checkUsername in core.telegram.org): a-z,
// 0-9 and _, 5 to 32 characters. The backend checks the same.
const TELEGRAM_USERNAME = /^[a-z0-9_]{5,32}$/;
const TELEGRAM_LINK = /^(https?:\/\/)?t\.me\//i;
const HEXTET = /^[0-9a-f]{1,4}$/;

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function redirect(location: AnotateRedirect): AnotateResult {
  return { status: 303, location };
}

/**
 * The phone as `+` and digits, and the country code used, without `+`. A
 * number written with `+` keeps its own country code, which stays unknown;
 * otherwise the code field goes first. A 0 or a 15 typed by the person
 * stays: the backend normalizes it (`+54 011 15...` becomes `+54911...`).
 */
function buildPhone(
  codigo: string,
  telefono: string,
):
  | { ok: true; phone: string; countryCode: string | null }
  | { ok: false; error: "telefono" | "codigo" } {
  const number = telefono.replace(PHONE_SEPARATORS, "");
  if (!PHONE.test(number)) return { ok: false, error: "telefono" };
  if (number.startsWith("+"))
    return { ok: true, phone: number, countryCode: null };
  const code = codigo.trim();
  if (!COUNTRY_CODE.test(code)) return { ok: false, error: "codigo" };
  const countryCode = code.replace("+", "");
  return { ok: true, phone: `+${countryCode}${number}`, countryCode };
}

/**
 * The Telegram username as the backend stores it: without spaces around,
 * a t.me link or a leading @, in lowercase. Null when it breaks Telegram's
 * rules. A space inside is not removed: it makes the value invalid.
 */
export function normalizeTelegram(raw: string): string | null {
  const username = raw.trim().replace(TELEGRAM_LINK, "").replace(/^@/, "");
  // Checked before lowercasing, like the backend: the Kelvin sign
  // lowercases to an ASCII k.
  if (!/^[\x00-\x7f]*$/.test(username)) return null;
  const lower = username.toLowerCase();
  return TELEGRAM_USERNAME.test(lower) ? lower : null;
}

/**
 * Checks the shape of the form fields and builds the backend body. The
 * country code goes apart, for `maskPhone`.
 */
export function parseAnotateForm(
  form: FormData,
):
  | { ok: true; body: RegistrationBody; countryCode: string | null }
  | { ok: false; error: AnotateError } {
  const meetupId = field(form, "meetup_id");
  if (!UUID.test(meetupId)) return { ok: false, error: "alter" };

  const alias = field(form, "alias").trim();
  if (alias.length < 1 || alias.length > MAX_ALIAS)
    return { ok: false, error: "alias" };

  const phone = buildPhone(field(form, "codigo"), field(form, "telefono"));
  if (!phone.ok) return phone;

  const telegram = normalizeTelegram(field(form, "telegram"));
  if (telegram === null) return { ok: false, error: "telegram" };

  if (field(form, "reglas") !== "on") return { ok: false, error: "reglas" };
  if (field(form, "mayor") !== "on") return { ok: false, error: "mayor" };

  const referral = field(form, "referido").trim();
  if (referral.length > MAX_REFERRAL) return { ok: false, error: "referido" };

  return {
    ok: true,
    countryCode: phone.countryCode,
    body: {
      meetup_id: meetupId,
      alias,
      phone: phone.phone,
      telegram_username: telegram,
      referred_by: referral === "" ? null : referral,
      accepted_rules: true,
      confirmed_adult: true,
    },
  };
}

/**
 * A phone fit for logs: keeps the leading `+`, the separators, the country
 * code when the number starts with it (`countryCode` in digits, null when
 * unknown) and the last four digits. With fewer than 10 digits, only the
 * last two stay.
 */
export function maskPhone(phone: string, countryCode: string | null): string {
  const digits = phone.replace(/\D/g, "");
  const total = digits.length;
  const long = total >= 10;
  const head =
    long && countryCode !== null && digits.startsWith(countryCode)
      ? countryCode.length
      : 0;
  const tail = long ? 4 : 2;
  let seen = 0;
  return phone.replace(/\d/g, (digit) => {
    seen += 1;
    return seen <= head || seen > total - tail ? digit : "*";
  });
}

/**
 * A Telegram username fit for logs, with the backend's rule: the first and
 * last characters, one `*` for each one between.
 */
export function maskTelegram(username: string): string {
  return (
    username[0] +
    "*".repeat(Math.max(username.length - 2, 0)) +
    username.slice(-1)
  );
}

/**
 * The /64 prefix of an IPv6 address, in short hextets (`2001:db8:0:1`), or
 * null when the address does not parse.
 */
function ipv6Prefix(ip: string): string | null {
  const halves = ip.toLowerCase().split("::");
  if (halves.length > 2) return null;
  const split = (half: string | undefined) =>
    half === undefined || half === "" ? [] : half.split(":");
  // An embedded IPv4 address at the end counts as two hextets.
  const width = (groups: string[]) =>
    groups.reduce((n, g) => n + (g.includes(".") ? 2 : 1), 0);
  const head = split(halves[0]);
  const tail = split(halves[1]);
  const missing = halves.length === 2 ? 8 - width(head) - width(tail) : 0;
  if (missing < 0) return null;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  const prefix = groups.slice(0, 4);
  if (prefix.length < 4 || !prefix.every((g) => HEXTET.test(g))) return null;
  return prefix.map((g) => parseInt(g, 16).toString(16)).join(":");
}

/**
 * Rate limit key of a client. An IPv6 client usually holds a whole /64,
 * so the key is the prefix, not the address.
 */
export function limitKey(ip: string | null): string {
  if (!ip) return "anotate:unknown";
  if (!ip.includes(":")) return `anotate:${ip}`;
  const prefix = ipv6Prefix(ip);
  return prefix ? `anotate:${prefix}::/64` : `anotate:${ip}`;
}

export interface TurnstileDeps {
  /** Absent when the production secret was not loaded. */
  secret: string | undefined;
  /** Hostnames siteverify may report for a valid token. */
  hostnames: string[];
  verifyUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

/**
 * Result of siteverify. `reason` is fit for logs: Cloudflare's error codes,
 * or a word of ours, never the token.
 */
export type TurnstileResult =
  { success: true } | { success: false; reason: string };

function siteverifyReason(result: Record<string, unknown>): string {
  const codes = result["error-codes"];
  const valid = Array.isArray(codes)
    ? codes.filter(
        (code): code is string =>
          typeof code === "string" && ERROR_CODE.test(code),
      )
    : [];
  return valid.length > 0 ? valid.slice(0, 5).join(",") : "rejected";
}

/**
 * Server side validation of a Turnstile token. Passes only when siteverify
 * answers `success: true` for one of our hostnames; any other answer, a
 * broken response or a timeout fails.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
export async function verifyTurnstile(
  token: string,
  ip: string | null,
  deps: TurnstileDeps & { secret: string },
): Promise<TurnstileResult> {
  if (token.length === 0 || token.length > MAX_TURNSTILE_TOKEN)
    return { success: false, reason: "token_shape" };
  const body = new URLSearchParams({ secret: deps.secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await deps.fetchImpl(deps.verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    if (response.status !== 200)
      return { success: false, reason: `status_${response.status}` };
    const result: unknown = await response.json();
    if (typeof result !== "object" || result === null)
      return { success: false, reason: "unreachable" };
    const fields = result as Record<string, unknown>;
    if (fields.success !== true)
      return { success: false, reason: siteverifyReason(fields) };
    return typeof fields.hostname === "string" &&
      deps.hostnames.includes(fields.hostname)
      ? { success: true }
      : { success: false, reason: "hostname" };
  } catch {
    return { success: false, reason: "unreachable" };
  }
}

export type LogLevel = "info" | "error";

export interface AnotateDeps {
  limiter: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
  ip: string | null;
  turnstile: TurnstileDeps;
  apiUrl: string;
  /** Absent in Previews: they never call the backend. */
  apiToken: string | undefined;
  /** True only in pull request Previews, where no token is expected. */
  preview: boolean;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  /**
   * Fixed events only, never the alias, the referral, the phone, the
   * Telegram username or the token (phone and username go masked). `error` is for what someone has to fix: config or the backend.
   */
  log: (
    level: LogLevel,
    event: string,
    data?: Record<string, string | number>,
  ) => void;
}

async function readDetail(response: Response): Promise<unknown> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== "object" || body === null) return null;
    return (body as Record<string, unknown>).detail ?? null;
  } catch {
    return null;
  }
}

async function underLimit(deps: AnotateDeps): Promise<boolean> {
  try {
    return (await deps.limiter.limit({ key: limitKey(deps.ip) })).success;
  } catch {
    // Turnstile and the backend's unique constraint still hold the line.
    deps.log("error", "anotate.limiter_error");
    return true;
  }
}

/** The form in the body, read only when its declared size is small. */
async function readForm(
  request: Request,
): Promise<FormData | { status: 411 | 413 } | null> {
  const length = request.headers.get("Content-Length");
  if (length === null) return { status: 411 };
  if (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)
    return { status: 413 };
  try {
    return await request.formData();
  } catch {
    return null;
  }
}

/** The backend refused the token or failed: someone has to look. */
function backendLevel(status: number): LogLevel {
  return status === 401 || status === 403 || status >= 500 ? "error" : "info";
}

/** Handles a POST of the /anotate form and says what to answer. */
export async function handleAnotate(
  request: Request,
  deps: AnotateDeps,
): Promise<AnotateResult> {
  if (!(await underLimit(deps))) {
    deps.log("info", "anotate.rate_limited");
    return redirect("/anotate?error=limite");
  }

  const form = await readForm(request);
  if (form === null) return redirect("/anotate?error=alter");
  if (!(form instanceof FormData)) return form;

  const { secret } = deps.turnstile;
  if (!secret) {
    deps.log("error", "anotate.no_turnstile_secret");
    return redirect("/anotate/error");
  }
  const token = field(form, "cf-turnstile-response");
  const turnstile = await verifyTurnstile(token, deps.ip, {
    ...deps.turnstile,
    secret,
  });
  if (!turnstile.success) {
    deps.log("info", "anotate.turnstile_failed", { reason: turnstile.reason });
    return redirect("/anotate?error=turnstile");
  }

  const parsed = parseAnotateForm(form);
  if (!parsed.ok) {
    deps.log("info", "anotate.invalid_field", { field: parsed.error });
    return redirect(`/anotate?error=${parsed.error}`);
  }

  if (!deps.apiToken) {
    deps.log(deps.preview ? "info" : "error", "anotate.no_token");
    return redirect("/anotate/error");
  }

  const phone = maskPhone(parsed.body.phone, parsed.countryCode);
  const telegram = maskTelegram(parsed.body.telegram_username);
  let response: Response;
  try {
    response = await deps.fetchImpl(
      `${deps.apiUrl}/integrations/registrations`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${deps.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(parsed.body),
        signal: AbortSignal.timeout(deps.timeoutMs),
      },
    );
  } catch {
    deps.log("error", "anotate.backend_unreachable", { phone, telegram });
    return redirect("/anotate/error");
  }

  if (response.status === 202) return redirect("/anotate/listo");

  deps.log(backendLevel(response.status), "anotate.backend_status", {
    status: response.status,
    phone,
    telegram,
  });
  if (response.status === 409 || response.status === 422) {
    const detail = await readDetail(response);
    if (response.status === 409 && detail === "registration_closed")
      return redirect("/anotate/cerrado");
    if (response.status === 422 && detail === "invalid_phone")
      return redirect("/anotate?error=telefono");
    if (response.status === 422 && detail === "invalid_telegram")
      return redirect("/anotate?error=telegram");
  }
  return redirect("/anotate/error");
}
