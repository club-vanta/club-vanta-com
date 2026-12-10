// The /anotate form: someone without a mazmo account asks to come to the
// open alter. The Worker checks the rate limit, Turnstile and the shape of
// the fields, in that order, and only then calls the backend with the
// club's API token. The backend normalizes the phone and owns every rule
// about the alter; the Worker only maps its answer to a page.

export type AnotateError =
  | "alias"
  | "telefono"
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

/** Body of `POST /integrations/registrations` in the backend. */
export interface RegistrationBody {
  meetup_id: string;
  alias: string;
  phone: string;
  referred_by: string | null;
  accepted_rules: true;
  confirmed_adult: true;
}

export const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COUNTRY_CODE = /^\+?\d{1,4}$/;
const PHONE = /^\+?\d{6,15}$/;
const PHONE_SEPARATORS = /[\s\-.()]/g;
const MAX_ALIAS = 64;
const MAX_REFERRAL = 200;
const MAX_TURNSTILE_TOKEN = 2048;

function field(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * The phone as `+` and digits. A number written with `+` keeps its own
 * country code; otherwise the code field goes first. A 0 or a 15 typed by
 * the person stays: the backend normalizes it (`+54 011 15...` becomes
 * `+54911...`).
 */
function buildPhone(codigo: string, telefono: string): string | null {
  const number = telefono.replace(PHONE_SEPARATORS, "");
  if (!PHONE.test(number)) return null;
  if (number.startsWith("+")) return number;
  const code = codigo.trim();
  if (!COUNTRY_CODE.test(code)) return null;
  return `+${code.replace("+", "")}${number}`;
}

/** Checks the shape of the form fields and builds the backend body. */
export function parseAnotateForm(
  form: FormData,
): { ok: true; body: RegistrationBody } | { ok: false; error: AnotateError } {
  const meetupId = field(form, "meetup_id");
  if (!UUID.test(meetupId)) return { ok: false, error: "alter" };

  const alias = field(form, "alias").trim();
  if (alias.length < 1 || alias.length > MAX_ALIAS)
    return { ok: false, error: "alias" };

  const phone = buildPhone(field(form, "codigo"), field(form, "telefono"));
  if (phone === null) return { ok: false, error: "telefono" };

  if (field(form, "reglas") !== "on") return { ok: false, error: "reglas" };
  if (field(form, "mayor") !== "on") return { ok: false, error: "mayor" };

  const referral = field(form, "referido").trim();
  if (referral.length > MAX_REFERRAL) return { ok: false, error: "referido" };

  return {
    ok: true,
    body: {
      meetup_id: meetupId,
      alias,
      phone,
      referred_by: referral === "" ? null : referral,
      accepted_rules: true,
      confirmed_adult: true,
    },
  };
}

/**
 * A phone fit for logs: keeps the leading `+`, the first five and the last
 * four digits, and the separators. With fewer than 10 digits, only the last
 * two stay.
 */
export function maskPhone(phone: string): string {
  const total = phone.replace(/\D/g, "").length;
  const head = total < 10 ? 0 : 5;
  const tail = total < 10 ? 2 : 4;
  let seen = 0;
  return phone.replace(/\d/g, (digit) => {
    seen += 1;
    return seen <= head || seen > total - tail ? digit : "*";
  });
}

export interface TurnstileDeps {
  secret: string;
  /** Hostnames siteverify may report for a valid token. */
  hostnames: string[];
  verifyUrl: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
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
  deps: TurnstileDeps,
): Promise<boolean> {
  if (token.length === 0 || token.length > MAX_TURNSTILE_TOKEN) return false;
  const body = new URLSearchParams({ secret: deps.secret, response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const response = await deps.fetchImpl(deps.verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(deps.timeoutMs),
    });
    if (response.status !== 200) return false;
    const result: unknown = await response.json();
    if (typeof result !== "object" || result === null) return false;
    const { success, hostname } = result as Record<string, unknown>;
    return (
      success === true &&
      typeof hostname === "string" &&
      deps.hostnames.includes(hostname)
    );
  } catch {
    return false;
  }
}

export interface AnotateDeps {
  limiter: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
  ip: string | null;
  turnstile: TurnstileDeps;
  apiUrl: string;
  /** Absent in Previews: they never call the backend. */
  apiToken: string | undefined;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  /** Fixed events only, never the alias, the referral, the phone or the token. */
  log: (event: string, data?: Record<string, string | number>) => void;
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
    const key = `anotate:${deps.ip ?? "unknown"}`;
    return (await deps.limiter.limit({ key })).success;
  } catch {
    // Turnstile and the backend's unique constraint still hold the line.
    deps.log("anotate.limiter_error");
    return true;
  }
}

/** Handles a POST of the /anotate form and says where to send the person. */
export async function handleAnotate(
  form: FormData,
  deps: AnotateDeps,
): Promise<AnotateRedirect> {
  if (!(await underLimit(deps))) {
    deps.log("anotate.rate_limited");
    return "/anotate?error=limite";
  }

  const token = field(form, "cf-turnstile-response");
  if (!(await verifyTurnstile(token, deps.ip, deps.turnstile))) {
    deps.log("anotate.turnstile_failed");
    return "/anotate?error=turnstile";
  }

  const parsed = parseAnotateForm(form);
  if (!parsed.ok) {
    deps.log("anotate.invalid_field", { field: parsed.error });
    return `/anotate?error=${parsed.error}`;
  }

  if (!deps.apiToken) {
    deps.log("anotate.no_token");
    return "/anotate/error";
  }

  const phone = maskPhone(parsed.body.phone);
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
    deps.log("anotate.backend_unreachable", { phone });
    return "/anotate/error";
  }

  if (response.status === 202) return "/anotate/listo";

  deps.log("anotate.backend_status", { status: response.status, phone });
  if (response.status === 409 || response.status === 422) {
    const detail = await readDetail(response);
    if (response.status === 409 && detail === "registration_closed")
      return "/anotate/cerrado";
    if (response.status === 422 && detail === "invalid_phone")
      return "/anotate?error=telefono";
  }
  return "/anotate/error";
}
