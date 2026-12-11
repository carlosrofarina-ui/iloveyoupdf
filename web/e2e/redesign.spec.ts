import { test, expect } from "@playwright/test";

// Redesign checks: the 3D hero loads lazily, falls back cleanly, and the new home sections render.
test.use({ video: process.env.PW_VIDEO ? "on" : "off" });

test("home hero falls back to the static stack under reduced motion", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const p = await ctx.newPage();
  await p.goto("/pt-BR");
  await expect(p.locator(".paper-stack")).toBeVisible();
  await p.waitForTimeout(2500);
  await expect(p.locator(".hero-stage canvas")).toHaveCount(0);
  await ctx.close();
});

test("home shows how-it-works, benefits, app download and FAQ", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByRole("heading", { name: "How it works" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download the Android app" })).toHaveAttribute("href", /github\.com\/carlosrofarina-ui\/iloveyoupdf\/releases/);
  const q = page.getByText("Do I need an account?");
  await q.click();
  await expect(page.getByText("Every tool works without signing up.")).toBeVisible();
});

test("tour: scroll the home in pt-BR", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/pt-BR");
  await page.waitForTimeout(3500);
  await page.screenshot({ path: "screenshots/hero-3d.png" });
  for (let y = 0; y < 5; y++) { await page.mouse.move(300 + y * 200, 300 + y * 60); await page.mouse.wheel(0, 700); await page.waitForTimeout(700); }
  await page.screenshot({ path: "screenshots/tour-end.png" });
});

test("tool cards light up on hover", async ({ browser }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
    const page = await ctx.newPage();
    await page.goto("/pt-BR#tools");
    const card = page.locator(".tool-card").nth(1);
    await card.scrollIntoViewIfNeeded();
    const b = (await card.boundingBox())!;
    await page.mouse.move(b.x + b.width * 0.3, b.y + b.height / 2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `screenshots/tool-card-hover_${colorScheme}.png`, clip: { x: b.x - 60, y: b.y - 80, width: 700, height: 300 } });
    await ctx.close();
  }
});

for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } }))
  for (const path of ["/pt-BR", "/pt-BR/merge-pdf", "/en/sign-pdf", "/ar", "/he/remove-pages", "/de", "/ru/pdf-to-markdown", "/fi", "/el", "/ja", "/hu/extract-pages", "/vi", "/th"])
    test(`no horizontal overflow on ${path} (${device})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport });
      const page = await ctx.newPage();
      await page.goto(path);
      await page.waitForTimeout(1500);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      expect(sw).toBeLessThanOrEqual(iw);
      await ctx.close();
    });
