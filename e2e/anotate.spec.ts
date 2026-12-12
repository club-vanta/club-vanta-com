import { expect, test } from "@playwright/test";
import { NEXT } from "./fixtures.mjs";
import { collectErrors, expectNoSeriousA11y, setScenario } from "./helpers";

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
