import { test, expect, type Page } from "@playwright/test";
import path from "path";

// The site's CSP (src/lib/security/headers.ts) must not block anything on the main pages.
const FX = path.resolve(__dirname, "../../tests/fixtures");

async function watch(page: Page) {
  const bad: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp ??= [];
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on("console", (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) bad.push(m.text()); });
  return async () => [...bad, ...((await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? [])))];
}

test.use({ permissions: ["camera"], launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("CSP: home (3D), login, tools with pdf.js, sign, forms", async ({ page }) => {
  const violations = await watch(page);
  for (const p of ["/pt-BR", "/pt-BR/login", "/pt-BR/register"]) { await page.goto(p); await page.waitForTimeout(1500); }
  for (const p of ["/pt-BR/remove-pages", "/pt-BR/sign-pdf", "/pt-BR/pdf-forms", "/pt-BR/edit-pdf", "/pt-BR/pdf-to-markdown"]) {
    await page.goto(p);
    await page.locator('input[type="file"]').first().setInputFiles(path.join(FX, "sample.pdf"));
    await page.waitForTimeout(2500); // pdf.js worker loads and renders
  }
  expect(await violations()).toEqual([]);
});

test("CSP: scanner with camera and live scan (SSE) between computer and phone", async ({ browser }) => {
  const ctx = await browser.newContext({ permissions: ["camera"] });
  const desk = await ctx.newPage();
  const v1 = await watch(desk);
  await desk.goto("/pt-BR/scan-to-pdf");
  await desk.waitForTimeout(1500);
  await desk.getByTestId("live-start").click();
  await expect(desk.getByTestId("live-state")).toHaveAttribute("data-state", "waiting");
  const url = await desk.getByTestId("live-link").getAttribute("href");
  const phone = await ctx.newPage();
  const v2 = await watch(phone);
  await phone.goto(url!);
  await expect(phone.getByTestId("live-shoot")).toBeEnabled();
  await expect(desk.getByTestId("live-state")).toHaveAttribute("data-state", "connected");
  expect([...(await v1()), ...(await v2())]).toEqual([]);
  await ctx.close();
});
