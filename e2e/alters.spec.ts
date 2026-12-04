import { expect, test } from "@playwright/test";
import { collectErrors, expectNoSeriousA11y, setScenario } from "./helpers";
import { NEXT, PAST } from "./fixtures.mjs";

const RED = "rgb(226, 87, 76)";
const isMobile = (name: string) => name === "mobile";

test.describe("/alters", () => {
  test("cabecera, cantidad de fechas y link de vuelta", async ({
    page,
    request,
  }) => {
    await setScenario(request, "with-next");
    await page.goto("/alters");
    await expect(page).toHaveTitle("Alters · Club Vanta");
    await expect(page.locator("h1")).toHaveText("TODOS LOS ALTERS", {
      useInnerText: true,
    });
    await expect(page.getByTestId("count")).toContainText(
      new RegExp(`${PAST.length}\\s*fechas desde`),
    );
    await expect(
      page.getByRole("link", { name: "← club-vanta.com", exact: true }),
    ).toHaveAttribute("href", "/");
  });

  test("el próximo primero, después los pasados del más nuevo al más viejo", async ({
    page,
    request,
  }) => {
    await setScenario(request, "with-next");
    await page.goto("/alters");
    const entries = page.getByTestId("archive-entry");
    await expect(entries).toHaveCount(PAST.length + 1);

    const first = entries.first();
    await expect(first).toHaveClass(/upcoming/);
    await expect(first.getByRole("heading")).toHaveText(NEXT.short_name);
    await expect(first).toContainText("Próximo");
    await expect(first).toContainText(NEXT.excerpt);
    await expect(
      first.getByRole("link", { name: /Anotate en el post/ }),
    ).toHaveAttribute("href", NEXT.mazmo_url);
    await expect(first.locator(".day")).toHaveCSS("color", RED);

    for (const [i, alter] of PAST.entries()) {
      const entry = entries.nth(i + 1);
      await expect(entry).not.toHaveClass(/upcoming/);
      await expect(entry.getByRole("heading")).toHaveText(alter.short_name);
      await expect(entry).toHaveAttribute("id", /^alter-\d{4}-\d{2}-\d{2}$/);
      await expect(
        entry.getByRole("link", { name: /Ver el post en mazmo/ }),
      ).toHaveAttribute("href", alter.mazmo_url);
      const img = entry.locator("img");
      await expect(img).toHaveAttribute("alt", `Flyer de ${alter.short_name}`);
      await expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
    }
  });

  test("sin próximo, solo los pasados", async ({ page, request }) => {
    await setScenario(request, "no-next");
    await page.goto("/alters");
    await expect(page.getByTestId("archive-entry")).toHaveCount(PAST.length);
    await expect(page.locator(".entry.upcoming")).toHaveCount(0);
  });

  test("sin portadas: el nombre ocupa el lugar del flyer", async ({
    page,
    request,
  }) => {
    await setScenario(request, "no-covers");
    await page.goto("/alters");
    await expect(page.locator(".archive img")).toHaveCount(0);
    await expect(page.locator(".blank").first()).toBeVisible();
  });

  // Down with no cached copy looks the same to the page as an empty list.
  test("sin alters responde 200 y manda a mazmo", async ({ page, request }) => {
    await setScenario(request, "empty");
    const errors = collectErrors(page);
    const response = await page.goto("/alters");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("archive-empty")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "@ClubVanta" }).first(),
    ).toHaveAttribute("href", "https://mazmo.net/@ClubVanta");
    await expect(page.getByTestId("count")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("no muestra datos privados del backend", async ({ page, request }) => {
    await setScenario(request, "with-next");
    await page.goto("/alters");
    const html = await page.content();
    expect(html).not.toContain(NEXT.extra.location_label);
  });

  test("la home linkea al archivo", async ({ page, request }) => {
    await setScenario(request, "no-next");
    await page.goto("/");
    await expect(
      page.locator("#pasados").getByRole("link", { name: /Todos los alters/ }),
    ).toHaveAttribute("href", "/alters");
  });

  test("en el celular la fecha va arriba y el flyer al lado del texto", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(!isMobile(testInfo.project.name), "mobile layout");
    await setScenario(request, "no-next");
    await page.goto("/alters");
    const entry = page.getByTestId("archive-entry").first();
    const date = (await entry.locator(".date").boundingBox())!;
    const cover = (await entry.locator(".cover").boundingBox())!;
    const text = (await entry.locator(".text").boundingBox())!;
    expect(date.y + date.height).toBeLessThanOrEqual(cover.y + 1);
    expect(text.x).toBeGreaterThanOrEqual(cover.x + cover.width);
  });

  test("en pantallas anchas, dos columnas que llenan el ancho", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    await setScenario(request, "no-next");
    await page.setViewportSize({ width: 2560, height: 1300 });
    await page.goto("/alters");
    const entries = page.getByTestId("archive-entry");
    const first = (await entries.nth(0).boundingBox())!;
    const second = (await entries.nth(1).boundingBox())!;
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(Math.abs(second.y - first.y)).toBeLessThan(2);
    expect(second.x + second.width).toBeGreaterThan(2560 - 100);
  });

  test("el extracto elegido a mano reemplaza al del backend", async ({
    page,
    request,
  }) => {
    await setScenario(request, "no-next");
    await page.goto("/alters");
    const fullContact = page
      .getByTestId("archive-entry")
      .filter({ hasText: "Full Contact" });
    await expect(fullContact.locator(".excerpt")).toHaveText(
      "Esta vez, Club Vanta entra en Full Contact.",
    );
  });

  test("sin scroll horizontal en ningún ancho", async ({
    page,
    request,
  }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    await setScenario(request, "with-next");
    for (const width of [320, 375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/alters");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
    }
  });

  test("sin violaciones serias de accesibilidad", async ({ page, request }) => {
    await setScenario(request, "with-next");
    const errors = collectErrors(page);
    await page.goto("/alters");
    await expectNoSeriousA11y(page);
    expect(errors).toEqual([]);
  });
});
