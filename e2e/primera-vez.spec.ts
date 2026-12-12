import { expect, test } from "@playwright/test";
import { collectErrors, expectNoSeriousA11y, setScenario } from "./helpers";

const isMobile = (name: string) => name === "mobile";

test.describe("/primera-vez", () => {
  test("cabecera, franja y link de vuelta", async ({ page }) => {
    await page.goto("/primera-vez");
    await expect(page).toHaveTitle("Primera vez · Club Vanta");
    await expect(page.locator("h1")).toHaveText("PRIMERA VEZ", {
      useInnerText: true,
    });
    await expect(page.locator(".band")).toHaveText(
      "NADIE NACE SABIENDO IR A UN ALTER.",
      { useInnerText: true },
    );
    await expect(page.locator(".intro")).toHaveText(
      "Si nunca viniste, esto es lo que tenés que saber.",
    );
    await expect(
      page.getByRole("link", { name: "← club-vanta.com", exact: true }),
    ).toHaveAttribute("href", "/");
  });

  test("la insignia cuenta las preguntas que hay", async ({ page }) => {
    await page.goto("/primera-vez");
    const questions = await page.getByTestId("faq").locator("li").count();
    await expect(page.getByTestId("count").locator("b")).toHaveText(
      String(questions),
    );
  });

  test("sí y no: dos listas con título", async ({ page }) => {
    await page.goto("/primera-vez");
    await expect(
      page.getByRole("heading", { name: "Lo que sí", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Lo que no", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("no")).toContainText("Prácticas");
    await expect(page.getByTestId("no")).toContainText("Fotos adentro");
    await expect(page.getByTestId("no")).not.toContainText("mazmo");
  });

  test("sin mazmo: la respuesta de cómo anotarse lleva a /anotate", async ({
    page,
  }) => {
    await page.goto("/primera-vez");
    const answer = page
      .getByTestId("faq")
      .locator("li")
      .filter({ hasText: "¿Cómo me anoto?" });
    await expect(answer).toContainText("Si no tenés mazmo");
    await expect(
      answer.getByRole("link", { name: "club-vanta.com/anotate" }),
    ).toHaveAttribute("href", "/anotate");
  });

  test("lleva a las reglas, a mazmo y al próximo alter", async ({ page }) => {
    await page.goto("/primera-vez");
    const main = page.locator("main");
    await expect(
      main.getByRole("link", { name: "club-vanta.com/reglas" }),
    ).toHaveAttribute("href", "/reglas");
    await expect(
      main.getByRole("link", { name: "+eventos-reuniones-argentina" }),
    ).toHaveAttribute("href", "https://mazmo.net/+eventos-reuniones-argentina");
    await expect(
      main.getByRole("link", { name: "@ClubVanta" }),
    ).toHaveAttribute("href", "https://mazmo.net/@ClubVanta");
    await expect(
      main.getByRole("link", { name: "club-vanta.com/alters" }),
    ).toHaveAttribute("href", "/alters");
    await expect(
      main.getByRole("link", { name: "Ver el próximo alter" }),
    ).toHaveAttribute("href", "/#proximo");
  });

  test("la home linkea a la guía", async ({ page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/");
    await expect(
      page.locator("#espacio").getByRole("link", { name: /Primera vez/ }),
    ).toHaveAttribute("href", "/primera-vez");
  });

  test("sí y no lado a lado en escritorio, uno debajo del otro en mobile", async ({
    page,
  }, testInfo) => {
    await page.goto("/primera-vez");
    const yes = (await page.getByTestId("yes").boundingBox())!;
    const no = (await page.getByTestId("no").boundingBox())!;
    if (isMobile(testInfo.project.name)) {
      expect(no.y).toBeGreaterThanOrEqual(yes.y + yes.height);
    } else {
      expect(no.x).toBeGreaterThanOrEqual(yes.x + yes.width);
    }
  });

  test("en pantallas anchas, las preguntas van en columnas y llenan el ancho", async ({
    page,
  }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    await page.setViewportSize({ width: 2560, height: 1300 });
    await page.goto("/primera-vez");
    const items = page.getByTestId("faq").locator("li");
    const first = (await items.nth(0).boundingBox())!;
    const second = (await items.nth(1).boundingBox())!;
    expect(second.x).toBeGreaterThan(first.x + first.width);
    const faq = (await page.getByTestId("faq").boundingBox())!;
    expect(faq.x + faq.width).toBeGreaterThan(2560 - 100);
  });

  test("no depende del backend: con 'down' responde 200 igual", async ({
    page,
    request,
  }) => {
    await setScenario(request, "down");
    const errors = collectErrors(page);
    const response = await page.goto("/primera-vez");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("sin scroll horizontal en ningún ancho", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    for (const width of [320, 375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/primera-vez");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
    }
  });

  test("sin violaciones serias de accesibilidad", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/primera-vez");
    await expectNoSeriousA11y(page);
    expect(errors).toEqual([]);
  });
});
