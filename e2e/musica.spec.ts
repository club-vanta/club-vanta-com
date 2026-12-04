import { expect, test } from "@playwright/test";
import { collectErrors, expectNoSeriousA11y, setScenario } from "./helpers";
import { PLAYLIST_ID } from "../src/lib/playlist";

const isMobile = (name: string) => name === "mobile";

test.describe("/musica", () => {
  // Spotify's player is a third party: the tests check that the page embeds
  // the right playlist, not Spotify itself, so it gets an empty page.
  test.beforeEach(async ({ page }) => {
    await page.route("https://open.spotify.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
    );
  });

  test("cabecera, franja y link de vuelta", async ({ page }) => {
    await page.goto("/musica");
    await expect(page).toHaveTitle("Música · Club Vanta");
    await expect(page.locator("h1")).toHaveText("LO QUE SUENA", {
      useInnerText: true,
    });
    await expect(page.locator(".band")).toHaveText(
      "LA MÚSICA QUE SUENA EN EL ALTER.",
      { useInnerText: true },
    );
    await expect(
      page.getByRole("link", { name: "← club-vanta.com", exact: true }),
    ).toHaveAttribute("href", "/");
  });

  test("embebe la playlist y ofrece abrirla en Spotify", async ({ page }) => {
    await page.goto("/musica");
    const player = page.locator(
      'iframe[title="Playlist de Club Vanta en Spotify"]',
    );
    await expect(player).toHaveAttribute(
      "src",
      `https://open.spotify.com/embed/playlist/${PLAYLIST_ID}?utm_source=generator&theme=0`,
    );
    await expect(player).toHaveAttribute("loading", "lazy");
    await expect(
      page.getByRole("link", { name: "Abrir en Spotify" }),
    ).toHaveAttribute(
      "href",
      `https://open.spotify.com/playlist/${PLAYLIST_ID}`,
    );
  });

  test("el disco asoma: al costado en escritorio, arriba en mobile", async ({
    page,
  }, testInfo) => {
    await page.goto("/musica");
    const record = (await page.getByTestId("record").boundingBox())!;
    const sleeve = (await page.locator(".sleeve").boundingBox())!;
    if (isMobile(testInfo.project.name)) {
      expect(record.y).toBeLessThan(sleeve.y);
    } else {
      expect(record.x + record.width).toBeGreaterThan(
        sleeve.x + sleeve.width + 100,
      );
    }
  });

  test("en pantallas anchas, texto y disco van lado a lado y llenan el ancho", async ({
    page,
  }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    await page.setViewportSize({ width: 2560, height: 1300 });
    await page.goto("/musica");
    const text = (await page.locator(".text").boundingBox())!;
    const stage = (await page.locator(".stage").boundingBox())!;
    expect(stage.x).toBeGreaterThanOrEqual(text.x + text.width);
    expect(stage.y).toBeLessThan(text.y + text.height);
    // The stage reaches the right side of the screen, past the padding.
    expect(stage.x + stage.width).toBeGreaterThan(2560 - 100);
  });

  test("el disco no gira con movimiento reducido", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/musica");
    await expect(page.locator(".record .label")).toHaveCSS(
      "animation-name",
      "none",
    );
  });

  test("sin scroll horizontal en ningún ancho", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo.project.name), "widths are set by hand");
    for (const width of [375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/musica");
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
    }
  });

  test("no depende del backend: con 'down' responde 200 igual", async ({
    page,
    request,
  }) => {
    await setScenario(request, "down");
    const errors = collectErrors(page);
    const response = await page.goto("/musica");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("sin violaciones serias de accesibilidad", async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto("/musica");
    await expectNoSeriousA11y(page);
    expect(errors).toEqual([]);
  });
});
