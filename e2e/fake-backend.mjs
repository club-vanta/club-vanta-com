// Stand-in for the alters backend during e2e tests. Listens on 127.0.0.1:4599.
//   GET  /public/alters        answers with the current scenario
//   POST /__scenario/<name>    switches the scenario
//   GET  /covers/<name>.png    serves the cover images from e2e/covers/
//   POST /integrations/registrations   answers per the registration mode
//                              and keeps the last request
//   POST /__registration/<mode>        switches the registration mode
//   GET  /__last-registration  the last request ({ authorization, body }) or null
//   POST /siteverify           fake Turnstile siteverify, per the Turnstile mode
//   POST /__turnstile/<mode>   switches the Turnstile mode
// Switching the scenario also puts both modes back to their defaults, so a
// test never inherits another test's mode.
import { createServer } from "node:http";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import {
  BACKEND_PORT,
  REGISTRATION_MODES,
  SCENARIOS,
  SLOW_MS,
  TURNSTILE_MODES,
} from "./fixtures.mjs";

const COVERS = new URL("./covers/", import.meta.url);
let scenario = "with-next";
let registrationMode = "accept";
let turnstileMode = "pass";
let lastRegistration = null;

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** Answers of `POST /integrations/registrations` for each mode. */
const REGISTRATION_ANSWERS = {
  accept: [202, ""],
  closed: [409, JSON.stringify({ detail: "registration_closed" })],
  "invalid-phone": [422, JSON.stringify({ detail: "invalid_phone" })],
  "invalid-telegram": [422, JSON.stringify({ detail: "invalid_telegram" })],
  down: [503, ""],
};

/** What siteverify answers with the Turnstile test secrets (2026-12-10). */
const SITEVERIFY_ANSWERS = {
  pass: () => ({
    success: true,
    challenge_ts: new Date().toISOString(),
    hostname: "example.com",
    "error-codes": [],
    metadata: { result_with_testing_key: true },
  }),
  fail: () => ({
    success: false,
    "error-codes": ["invalid-input-response"],
    messages: [],
    metadata: { result_with_testing_key: true },
  }),
};

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

  if (req.method === "POST" && url.pathname.startsWith("/__scenario/")) {
    const name = url.pathname.slice("/__scenario/".length);
    if (!(name in SCENARIOS)) return send(res, 400, `unknown scenario ${name}`);
    scenario = name;
    registrationMode = "accept";
    turnstileMode = "pass";
    lastRegistration = null;
    return send(res, 200, JSON.stringify({ scenario }));
  }

  if (req.method === "POST" && url.pathname.startsWith("/__registration/")) {
    const mode = url.pathname.slice("/__registration/".length);
    if (!REGISTRATION_MODES.includes(mode))
      return send(res, 400, `unknown registration mode ${mode}`);
    registrationMode = mode;
    lastRegistration = null;
    return send(res, 200, JSON.stringify({ registrationMode }));
  }

  if (req.method === "POST" && url.pathname.startsWith("/__turnstile/")) {
    const mode = url.pathname.slice("/__turnstile/".length);
    if (!TURNSTILE_MODES.includes(mode))
      return send(res, 400, `unknown turnstile mode ${mode}`);
    turnstileMode = mode;
    return send(res, 200, JSON.stringify({ turnstileMode }));
  }

  if (req.method === "GET" && url.pathname === "/__last-registration") {
    return send(res, 200, JSON.stringify(lastRegistration));
  }

  if (req.method === "POST" && url.pathname === "/integrations/registrations") {
    const text = await readBody(req);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    lastRegistration = {
      authorization: req.headers.authorization ?? null,
      body,
    };
    const [status, answer] = REGISTRATION_ANSWERS[registrationMode];
    if (status === 202) {
      res.writeHead(202);
      return res.end();
    }
    return send(res, status, answer);
  }

  if (req.method === "POST" && url.pathname === "/siteverify") {
    await readBody(req);
    return send(res, 200, JSON.stringify(SITEVERIFY_ANSWERS[turnstileMode]()));
  }

  if (req.method === "GET" && url.pathname === "/public/alters") {
    if (scenario === "down") return send(res, 503, "unavailable", "text/plain");
    const body = JSON.stringify(SCENARIOS[scenario](new Date()));
    if (scenario === "slow") {
      const timer = setTimeout(() => send(res, 200, body), SLOW_MS);
      res.on("close", () => clearTimeout(timer));
      return;
    }
    return send(res, 200, body);
  }

  const cover = url.pathname.match(/^\/covers\/(open|full)\.png$/);
  if (req.method === "GET" && cover) {
    const png = await readFile(new URL(`${cover[1]}.png`, COVERS));
    return send(res, 200, png, "image/png");
  }

  if (req.method === "GET" && url.pathname === "/__health") {
    return send(res, 200, JSON.stringify({ scenario }));
  }

  send(res, 404, "not found", "text/plain");
});

server.listen(BACKEND_PORT, "127.0.0.1", () => {
  console.log(`fake backend on http://127.0.0.1:${BACKEND_PORT}`);
});
