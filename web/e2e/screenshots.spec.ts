import { test, expect } from "@playwright/test";

const locales = ["pt-BR", "es", "en"];
const pages = ["", "merge-pdf", "compress-pdf", "sign-pdf"];
const themes = ["light", "dark"] as const;
const devices = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };

for (const locale of locales)
  for (const page of pages)
    for (const theme of themes)
      for (const [device, viewport] of Object.entries(devices))
        test(`${locale} ${page || "home"} ${theme} ${device}`, async ({ browser }) => {
          const ctx = await browser.newContext({ viewport, colorScheme: theme, deviceScaleFactor: device === "mobile" ? 2 : 1 });
          const p = await ctx.newPage();
          await p.goto(`/${locale}/${page}`);
          await expect(p.locator("html")).toHaveAttribute("lang", locale);
          await expect(p.locator("h1")).toBeVisible();
          if (theme === "dark") await expect(p.locator("html")).toHaveClass(/dark/);
          await p.evaluate(() => document.fonts.ready);
          // Scroll through once so scroll-revealed sections are in their final state
          await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); });
          await p.waitForTimeout(800);
          await p.screenshot({ path: `screenshots/${locale}_${page || "home"}_${theme}_${device}.png`, fullPage: device === "desktop" || page === "" });
          await ctx.close();
        });

test("home search filters tools and the 404 page is translated", async ({ page }) => {
  await page.goto("/en");
  await page.getByRole("searchbox").fill("password");
  await expect(page.getByRole("link", { name: /Protect PDF/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Merge PDF/ })).toHaveCount(0);
  const res = await page.goto("/es/no-existe");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Página no encontrada" })).toBeVisible();
});
