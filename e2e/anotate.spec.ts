import { expect, test } from "@playwright/test";
import { E2E_API_TOKEN, NEXT } from "./fixtures.mjs";
import {
  collectErrors,
  expectNoSeriousA11y,
  lastRegistration,
  postAnotate,
  setRegistrationMode,
  setScenario,
  setTurnstileMode,
  testIp,
} from "./helpers";

const MAZMO = "https://mazmo.net/@ClubVanta";
const TEST_SITEKEY = "1x00000000000000000000AA";
const TURNSTILE = [".cf-turnstile"];

test.describe("/anotate: la página", () => {
  test("with-next: muestra el alter abierto y el form", async ({
    page,
    request,
  }) => {
    await setScenario(request, "with-next");
    const errors = collectErrors(page);
    const response = await page.goto("/anotate");
    expect(response?.status()).toBe(200);
    expect(response?.headers()["cache-control"]).toBe("public, max-age=60");
    await expect(page).toHaveTitle(/Club Vanta/);
    await expect(page.getByTestId("anotate-alter")).toContainText(
      NEXT.short_name,
    );
    await expect(page.locator('input[name="meetup_id"]')).toHaveValue(NEXT.id);
    const form = page.getByTestId("anotate-form");
    await expect(form).toHaveAttribute("method", "post");
    await expect(form).toHaveAttribute("action", "/api/anotate");
    await expect(form.getByRole("link", { name: /reglas/i })).toHaveAttribute(
      "href",
      "/reglas",
    );
    await expect(page.locator(".cf-turnstile")).toHaveAttribute(
      "data-sitekey",
      TEST_SITEKEY,
    );
    // Whoever has mazmo signs up in the open alter's post.
    await expect(page.locator(".band").getByRole("link")).toHaveAttribute(
      "href",
      NEXT.mazmo_url,
    );
    // The Telegram field: a fixed @ glued to the input, and its hint.
    const telegram = page.getByLabel("Usuario de Telegram");
    await expect(telegram).toHaveAttribute("placeholder", "usuario");
    await expect(telegram).toHaveAttribute("required", "");
    await expect(telegram).toHaveAttribute("autocapitalize", "none");
    await expect(telegram).toHaveAttribute("aria-describedby", "telegram-hint");
    await expect(page.locator("#telegram-hint")).toHaveText(
      "¿No tenés usuario? Se crea en Telegram, en Ajustes > Usuario.",
    );
    await expect(page.locator(".handle .at")).toHaveText("@");
    expect(errors).toEqual([]);
  });

  test("next-closed: sin form, manda a mazmo, 200", async ({
    page,
    request,
  }) => {
    await setScenario(request, "next-closed");
    const response = await page.goto("/anotate");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("anotate-closed")).toBeVisible();
    await expect(page.getByTestId("anotate-form")).toHaveCount(0);
    await expect(
      page.getByTestId("anotate-closed").getByRole("link"),
    ).toHaveAttribute("href", MAZMO);
  });

  test("no-next: sin form", async ({ page, request }) => {
    await setScenario(request, "no-next");
    const response = await page.goto("/anotate");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("anotate-closed")).toBeVisible();
    await expect(page.getByTestId("anotate-form")).toHaveCount(0);
    await expect(page.locator(".band").getByRole("link")).toHaveAttribute(
      "href",
      MAZMO,
    );
  });

  test("down con copia vieja: sin form", async ({ browser, page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate");
    await expect(page.getByTestId("anotate-form")).toBeVisible();

    await setScenario(request, "down");
    // A new context, so the browser cache cannot answer for the server.
    const context = await browser.newContext();
    const second = await context.newPage();
    const response = await second.goto(new URL("/anotate", page.url()).href);
    expect(response?.status()).toBe(200);
    await expect(second.getByTestId("anotate-closed")).toBeVisible();
    await expect(second.getByTestId("anotate-form")).toHaveCount(0);
    await context.close();
  });

  test("?error=telefono marca el campo", async ({ page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate?error=telefono");
    const summary = page.getByTestId("anotate-error");
    await expect(summary).toBeVisible();
    await expect(summary).toHaveAttribute("role", "alert");
    // Focused on load, without any script of the site.
    await expect(summary).toBeFocused();
    await expect(summary.getByRole("link")).toHaveAttribute(
      "href",
      "#telefono",
    );
    const phone = page.locator('input[name="telefono"]');
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    const describedBy = (await phone.getAttribute("aria-describedby")) ?? "";
    expect(describedBy.split(" ")).toContain("telefono-error");
    await expect(page.locator("#telefono-error")).toHaveText(
      "Revisá el número: tiene que tener código de área.",
    );
    // The values never travel in the URL: the form comes back empty.
    await expect(phone).toHaveValue("");
    await expect(page.locator('input[name="alias"]')).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("?error=telegram marca el usuario de Telegram", async ({
    page,
    request,
  }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate?error=telegram");
    const summary = page.getByTestId("anotate-error");
    await expect(summary.getByRole("link")).toHaveAttribute(
      "href",
      "#telegram",
    );
    const telegram = page.getByLabel("Usuario de Telegram");
    await expect(telegram).toHaveAttribute("aria-invalid", "true");
    await expect(telegram).toHaveAttribute(
      "aria-describedby",
      "telegram-hint telegram-error",
    );
    await expect(page.locator("#telegram-error")).toHaveText(
      "Revisá tu usuario de Telegram: de 5 a 32 letras, números o _.",
    );
  });

  test("?error=codigo marca el código de país", async ({ page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate?error=codigo");
    const summary = page.getByTestId("anotate-error");
    await expect(summary).toBeFocused();
    await expect(summary.getByRole("link")).toHaveAttribute("href", "#codigo");
    const code = page.locator('input[name="codigo"]');
    await expect(code).toHaveAttribute("aria-invalid", "true");
    await expect(code).toHaveAttribute("aria-describedby", "codigo-error");
    await expect(page.locator("#codigo-error")).toHaveText(
      "Revisá el código de país: un + y hasta 4 números, como +54.",
    );
    await expect(page.locator('input[name="telefono"]')).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  test("?error=turnstile linkea al botón de enviar", async ({
    page,
    request,
  }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate?error=turnstile");
    const link = page.getByTestId("anotate-error").getByRole("link");
    await expect(link).toHaveAttribute("href", "#enviar");
    await link.click();
    await expect(page.getByRole("button", { name: /pedir/i })).toBeFocused();
  });

  test("?error=cualquiera se ignora", async ({ page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/anotate?error=cualquiera");
    await expect(page.getByTestId("anotate-form")).toBeVisible();
    await expect(page.getByTestId("anotate-error")).toHaveCount(0);
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test("listo, cerrado y error responden 200 con su texto", async ({
    page,
  }) => {
    const pages = [
      ["/anotate/listo", /te escribimos por WhatsApp/],
      ["/anotate/cerrado", /cambió o se cerró/],
      ["/anotate/error", /probá más tarde/],
    ] as const;
    for (const [path, text] of pages) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      expect(response?.headers()["cache-control"], path).toBe("no-store");
      await expect(page.getByTestId("result")).toContainText(text);
    }
    await page.goto("/anotate/cerrado");
    await expect(
      page.getByTestId("result").getByRole("link", { name: /fecha/i }),
    ).toHaveAttribute("href", "/anotate");
  });

  test("sin violaciones serias de accesibilidad", async ({ page, request }) => {
    await setScenario(request, "with-next");
    for (const path of [
      "/anotate",
      "/anotate?error=telefono",
      "/anotate?error=telegram",
      "/anotate/listo",
      "/anotate/cerrado",
      "/anotate/error",
    ]) {
      await page.goto(path);
      await expectNoSeriousA11y(page, TURNSTILE);
    }
    await setScenario(request, "no-next");
    await page.goto("/anotate");
    await expectNoSeriousA11y(page);
  });
});

/** A valid form, as the browser sends it with the Turnstile test sitekey. */
const VALID = {
  meetup_id: NEXT.id,
  alias: "Luna",
  codigo: "+54",
  telefono: "11 1234-5678",
  telegram: "@Luna_Tg",
  reglas: "on",
  mayor: "on",
  referido: "",
  "cf-turnstile-response": "XXXX.DUMMY.TOKEN.XXXX",
};

test.describe("/anotate: el envío", () => {
  test.beforeEach(async ({ request }) => setScenario(request, "with-next"));

  test("enviado: el form lleva a /anotate/listo y el backend recibe el pedido", async ({
    page,
    request,
  }, testInfo) => {
    const ip = testIp(testInfo, 1);
    // The IP goes only on the POST to the Worker, never to Cloudflare.
    await page.route("**/api/anotate", (route) =>
      route.continue({
        headers: { ...route.request().headers(), "cf-connecting-ip": ip },
      }),
    );
    const errors = collectErrors(page);
    await page.goto("/anotate");
    await page.getByLabel("¿Cómo querés que te llamemos?").fill("Luna");
    await page.getByLabel(/teléfono/i).fill("11 1234-5678");
    await page.getByLabel("Usuario de Telegram").fill("@Luna_Tg");
    await page.getByLabel(/reglas/i).check();
    await page.getByLabel(/18/).check();
    await expect(
      page.locator('input[name="cf-turnstile-response"]'),
    ).not.toHaveValue("", { timeout: 15_000 });
    await page.getByRole("button", { name: /enviar|pedir/i }).click();
    await expect(page).toHaveURL(/\/anotate\/listo$/);
    const last = await lastRegistration(request);
    expect(last?.authorization).toBe(`Bearer ${E2E_API_TOKEN}`);
    expect(last?.body).toEqual({
      meetup_id: NEXT.id,
      alias: "Luna",
      phone: "+541112345678",
      telegram_username: "luna_tg",
      referred_by: null,
      accepted_rules: true,
      confirmed_adult: true,
    });
    expect(errors).toEqual([]);
  });

  test("alter que cambió: 409 lleva a /anotate/cerrado", async ({
    request,
  }, testInfo) => {
    await setRegistrationMode(request, "closed");
    expect(await postAnotate(request, VALID, testIp(testInfo, 2))).toEqual({
      status: 303,
      location: "/anotate/cerrado",
    });
  });

  test("número inválido: 422 vuelve al form", async ({ request }, testInfo) => {
    await setRegistrationMode(request, "invalid-phone");
    expect(await postAnotate(request, VALID, testIp(testInfo, 3))).toEqual({
      status: 303,
      location: "/anotate?error=telefono",
    });
  });

  test("Telegram inválido según el backend: 422 vuelve al form", async ({
    request,
  }, testInfo) => {
    await setRegistrationMode(request, "invalid-telegram");
    expect(await postAnotate(request, VALID, testIp(testInfo, 12))).toEqual({
      status: 303,
      location: "/anotate?error=telegram",
    });
  });

  test("un link de t.me llega al backend como usuario", async ({
    request,
  }, testInfo) => {
    expect(
      await postAnotate(
        request,
        { ...VALID, telegram: "https://t.me/Luna_Tg" },
        testIp(testInfo, 14),
      ),
    ).toEqual({ status: 303, location: "/anotate/listo" });
    const last = await lastRegistration(request);
    expect(last?.body).toMatchObject({ telegram_username: "luna_tg" });
  });

  test("Telegram inválido: vuelve al form sin llamar al backend", async ({
    request,
  }, testInfo) => {
    expect(
      await postAnotate(
        request,
        { ...VALID, telegram: "luna" },
        testIp(testInfo, 13),
      ),
    ).toEqual({ status: 303, location: "/anotate?error=telegram" });
    expect(await lastRegistration(request)).toBeNull();
  });

  test("backend caído: /anotate/error", async ({ page, request }, testInfo) => {
    await setRegistrationMode(request, "down");
    const result = await postAnotate(request, VALID, testIp(testInfo, 4));
    expect(result).toEqual({ status: 303, location: "/anotate/error" });
    await page.goto(result.location ?? "");
    await expect(page.getByTestId("result")).toContainText("probá más tarde");
  });

  test("Turnstile inválido: vuelve al form y no llama al backend", async ({
    request,
  }, testInfo) => {
    await setTurnstileMode(request, "fail");
    expect(await postAnotate(request, VALID, testIp(testInfo, 5))).toEqual({
      status: 303,
      location: "/anotate?error=turnstile",
    });
    expect(await lastRegistration(request)).toBeNull();
  });

  test("límite: el cuarto envío en un minuto se frena", async ({
    request,
  }, testInfo) => {
    const ip = testIp(testInfo, 9);
    for (let i = 0; i < 3; i++) {
      expect(await postAnotate(request, VALID, ip)).toEqual({
        status: 303,
        location: "/anotate/listo",
      });
    }
    expect(await postAnotate(request, VALID, ip)).toEqual({
      status: 303,
      location: "/anotate?error=limite",
    });
  });

  test("campo faltante: vuelve al form sin llamar al backend", async ({
    request,
  }, testInfo) => {
    const withoutAdult: Record<string, string> = { ...VALID };
    delete withoutAdult.mayor;
    expect(
      await postAnotate(request, withoutAdult, testIp(testInfo, 6)),
    ).toEqual({ status: 303, location: "/anotate?error=mayor" });
    expect(await lastRegistration(request)).toBeNull();
  });

  test("código de país inválido: vuelve al form marcando el código", async ({
    request,
  }, testInfo) => {
    expect(
      await postAnotate(
        request,
        { ...VALID, codigo: "AR" },
        testIp(testInfo, 10),
      ),
    ).toEqual({ status: 303, location: "/anotate?error=codigo" });
    expect(await lastRegistration(request)).toBeNull();
  });

  test("cuerpo de más de 8 KB: 413 sin llamar al backend", async ({
    request,
  }, testInfo) => {
    const result = await postAnotate(
      request,
      { ...VALID, referido: "x".repeat(9000) },
      testIp(testInfo, 11),
    );
    expect(result.status).toBe(413);
    expect(await lastRegistration(request)).toBeNull();
  });

  test("POST de otro origen: 403", async ({ request }, testInfo) => {
    const result = await postAnotate(
      request,
      VALID,
      testIp(testInfo, 7),
      "https://evil.example",
    );
    expect(result.status).toBe(403);
    expect(await lastRegistration(request)).toBeNull();
  });

  test("sin alter abierto: un meetup_id viejo da lo que diga el backend", async ({
    request,
  }, testInfo) => {
    await setScenario(request, "no-next");
    await setRegistrationMode(request, "closed");
    expect(await postAnotate(request, VALID, testIp(testInfo, 8))).toEqual({
      status: 303,
      location: "/anotate/cerrado",
    });
  });

  test("el HTML no tiene datos de ubicación", async ({ request }) => {
    const html = await (await request.get("/anotate")).text();
    expect(html).toContain(NEXT.short_name);
    for (const word of [
      /Chile/,
      /\blat\b/,
      /\blng\b/,
      /\baddress\b/i,
      /latitude|longitude|location_label/,
    ]) {
      expect(html).not.toMatch(word);
    }
  });
});
