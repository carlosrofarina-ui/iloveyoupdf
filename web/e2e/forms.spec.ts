import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import { formPdf } from "../src/lib/edit/pdf";
import { blankPdf } from "../src/lib/sign/pdf";
import { createFields, readForm } from "../src/lib/forms/pdf";
import { newField } from "../src/lib/forms/model";

async function open(page: Page, bytes: Uint8Array, locale = "pt-BR") {
  await page.goto(`/${locale}/pdf-forms`);
  await page.getByTestId("file-input").setInputFiles({ name: "ficha.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
  await expect(page.getByTestId("page").locator("canvas")).toBeVisible();
  await page.getByTestId("page").evaluate((e) => e.scrollIntoView({ block: "center" }));
}
async function downloaded(page: Page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download").click()]);
  return new Uint8Array(fs.readFileSync((await dl.path())!));
}

test("forms: fill on the page, required check, flatten", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const src = await createFields(await formPdf(), [{ ...newField("text", 0, { x: 0.27, y: 0.5, w: 0.3, h: 0.03 }, 1), name: "cidade", required: true }]);
  await open(page, src);
  const pageEl = page.getByTestId("page");
  // controls are laid over the page
  await pageEl.locator('input[data-field="nome"]').fill("Maria Silva");
  await pageEl.locator('[data-field="aceito"]').click();
  await pageEl.locator('[data-field="plano"][data-option="pro"]').click();
  await pageEl.locator('select[data-field="estado"]').selectOption("RJ");
  // required field left empty → blocked
  await page.getByTestId("generate").click();
  await expect(page.getByText("Preencha o campo obrigatório: cidade")).toBeVisible();
  await expect(page.getByTestId("download")).toHaveCount(0);
  await pageEl.locator('input[data-field="cidade"]').fill("Recife");
  await page.getByTestId("generate").click();
  let out = await downloaded(page);
  const v = Object.fromEntries((await readForm(out)).map((f) => [f.name, f.value]));
  expect(v).toMatchObject({ nome: "Maria Silva", aceito: true, plano: "pro", estado: "RJ", cidade: "Recife" });
  // flatten → no fields left
  await page.getByTestId("flatten").check();
  await page.getByTestId("generate").click();
  out = await downloaded(page);
  expect(await readForm(out)).toEqual([]);
});

test("forms: a PDF without fields suggests Create; drawing fields makes a real form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, await blankPdf([{ width: 595, height: 842 }]));
  await expect(page.getByTestId("no-fields")).toBeVisible();
  await page.getByTestId("no-fields").getByRole("button").click();
  await expect(page.locator('[data-tab="create"]')).toHaveAttribute("aria-selected", "true");
  const p = (await page.getByTestId("page").boundingBox())!;
  const drag = async (a: [number, number], b: [number, number]) => {
    await page.mouse.move(p.x + p.width * a[0], p.y + p.height * a[1]);
    await page.mouse.down();
    await page.mouse.move(p.x + p.width * b[0], p.y + p.height * b[1], { steps: 5 });
    await page.mouse.up();
  };
  // text field by dragging, named and required
  await page.locator('[data-kind="text"]').click();
  await drag([0.1, 0.1], [0.5, 0.14]);
  await page.getByTestId("field-name").fill("nome_completo");
  await page.getByTestId("field-required").check();
  // checkbox and signature by clicking (default size)
  await page.locator('[data-kind="checkbox"]').click();
  await page.mouse.click(p.x + p.width * 0.1, p.y + p.height * 0.3);
  await page.locator('[data-kind="signature"]').click();
  await page.mouse.click(p.x + p.width * 0.1, p.y + p.height * 0.6);
  await expect(page.getByTestId("new-field")).toHaveCount(3);
  // move the signature with the select tool
  await page.locator('[data-kind="select"]').click();
  const sig = page.locator('[data-testid="new-field"][data-kind="signature"]');
  const b = (await sig.boundingBox())!;
  await page.mouse.move(b.x + 10, b.y + 10);
  await page.mouse.down();
  await page.mouse.move(b.x + 10 + p.width * 0.2, b.y + 10, { steps: 5 });
  await page.mouse.up();
  await page.getByTestId("generate").click();
  const out = await downloaded(page);
  const f = await readForm(out);
  expect(f.map((x) => [x.name, x.type])).toEqual([["nome_completo", "text"], ["checkbox", "checkbox"], ["signature", "signature"]]);
  expect(f[0].required).toBe(true);
  expect(f[0].widgets[0].x).toBeCloseTo(0.1, 1);
  expect(f[2].widgets[0].x).toBeCloseTo(0.3, 1);
  // and it can be filled right away
  await page.getByRole("button", { name: "Testar preenchendo agora" }).click();
  await expect(page.locator('[data-tab="fill"]')).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("page").locator('input[data-field="nome_completo"]')).toBeVisible();
});

for (const locale of ["pt-BR", "es", "en", "ar"]) {
  for (const scheme of ["light", "dark"] as const) {
    test(`forms: no horizontal overflow /${locale}/pdf-forms (mobile, ${scheme})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
      const page = await ctx.newPage();
      await open(page, await formPdf(), locale);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      if (locale !== "ar") await page.screenshot({ path: `screenshots/pdf-forms_${locale}_mobile_${scheme}.png`, fullPage: true });
      await ctx.close();
    });
  }
}
