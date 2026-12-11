import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { formPdf, readFields } from "../src/lib/edit/pdf";

async function open(page: Page, locale = "pt-BR") {
  await page.goto(`/${locale}/edit-pdf`);
  await page.getByTestId("file-input").setInputFiles({ name: "ficha.pdf", mimeType: "application/pdf", buffer: Buffer.from(await formPdf()) });
  await expect(page.getByTestId("page")).toBeVisible();
  await expect(page.getByTestId("page").locator("canvas")).toBeVisible();
  await page.getByTestId("page").evaluate((e) => e.scrollIntoView({ block: "center" }));
}

/** Drag on the page between two fractions. */
async function drag(page: Page, a: [number, number], b: [number, number]) {
  await page.getByTestId("page").evaluate((e) => e.scrollIntoView({ block: "center" }));
  const p = (await page.getByTestId("page").boundingBox())!;
  await page.mouse.move(p.x + p.width * a[0], p.y + p.height * a[1]);
  await page.mouse.down();
  await page.mouse.move(p.x + p.width * b[0], p.y + p.height * b[1], { steps: 6 });
  await page.mouse.up();
}

async function pageText(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const c = doc.getPage(0).node.get(PDFName.of("Contents"));
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  return refs.map((r) => {
    const s = doc.context.lookup(r!);
    return s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : "";
  }).join("\n");
}

test("edit: text + shape + form end up in the downloaded PDF", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  // text
  await page.locator('[data-tool="text"]').click();
  await page.getByTestId("page").evaluate((e) => e.scrollIntoView({ block: "center" }));
  const p = (await page.getByTestId("page").boundingBox())!;
  await page.mouse.click(p.x + p.width * 0.1, p.y + p.height * 0.85);
  await page.getByTestId("text-content").fill("Assinado em Lisboa");
  // rectangle
  await page.locator('[data-tool="rect"]').click();
  await drag(page, [0.55, 0.8], [0.9, 0.9]);
  await expect(page.getByTestId("edit-obj")).toHaveCount(2);
  // undo / redo
  await page.getByRole("button", { name: "Desfazer" }).click();
  await expect(page.getByTestId("edit-obj")).toHaveCount(1);
  await page.getByRole("button", { name: "Refazer" }).click();
  await expect(page.getByTestId("edit-obj")).toHaveCount(2);
  // highlight + freehand
  await page.locator('[data-tool="highlight"]').click();
  await drag(page, [0.08, 0.085], [0.2, 0.105]);
  await page.locator('[data-tool="ink"]').click();
  await drag(page, [0.6, 0.6], [0.8, 0.65]);
  await expect(page.getByTestId("edit-obj")).toHaveCount(4);
  // form
  await page.getByLabel("nome", { exact: true }).fill("Maria Silva");
  await page.getByLabel("aceito").check();
  await page.getByLabel("pro").check();
  await page.getByLabel("estado").selectOption("MG");
  await page.locator('[data-tool="select"]').click();
  await page.screenshot({ path: "screenshots/edit-pdf_desktop.png", fullPage: true });

  await page.getByRole("button", { name: "Gerar PDF editado" }).click();
  const link = page.getByRole("link", { name: /^Baixar / });
  await expect(link).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(dl.suggestedFilename()).toBe("ficha-editado.pdf");
  const out = new Uint8Array(fs.readFileSync((await dl.path())!));
  const fields = Object.fromEntries((await readFields(out)).map((f) => [f.name, f.value]));
  expect(fields).toMatchObject({ nome: "Maria Silva", aceito: true, plano: "pro", estado: "MG" });
  const s = await pageText(out);
  expect(s).toContain("<417373696E61646F206D204C6973626F61>".replace("6D", "656D")); // "Assinado em Lisboa" as hex
  // the text sits near the bottom-left where it was clicked (A4: 595×842, y from the bottom)
  const m = /1 0 0 1 ([\d.]+) ([\d.]+) Tm\s*<417373/.exec(s)!;
  expect(Number(m[1])).toBeGreaterThan(50); expect(Number(m[1])).toBeLessThan(70);
  expect(Number(m[2])).toBeGreaterThan(100); expect(Number(m[2])).toBeLessThan(130);
  expect(s).toMatch(/\/GS-\d+ gs/); // highlight
});

test("edit: move, resize and delete with the keyboard", async ({ page }) => {
  await open(page, "en");
  await page.locator('[data-tool="ellipse"]').click();
  await drag(page, [0.3, 0.3], [0.5, 0.4]);
  const obj = page.getByTestId("edit-obj").first();
  const before = (await obj.boundingBox())!;
  const h = (await page.getByTestId("handle-2").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down(); await page.mouse.move(h.x + 60, h.y + 40, { steps: 5 }); await page.mouse.up();
  const after = (await obj.boundingBox())!;
  expect(after.width).toBeGreaterThan(before.width + 40);
  await page.keyboard.press("ArrowRight");
  expect((await obj.boundingBox())!.x).toBeGreaterThan(after.x);
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("edit-obj")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("edit-obj")).toHaveCount(1);
});

for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } }))
  for (const [locale, scheme] of [["pt-BR", "light"], ["es", "dark"], ["ar", "light"], ["de", "dark"], ["ja", "light"]] as const)
    test(`edit: no horizontal overflow /${locale}/edit-pdf with a document (${device}, ${scheme})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme });
      const page = await ctx.newPage();
      await open(page, locale);
      await page.locator('[data-tool="text"]').click();
      await page.waitForTimeout(500);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      expect(sw).toBeLessThanOrEqual(iw);
      if (locale === "pt-BR" || locale === "es") await page.screenshot({ path: `screenshots/edit-pdf_${locale}_${device}_${scheme}.png`, fullPage: device === "mobile" });
      await ctx.close();
    });
