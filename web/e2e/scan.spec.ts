import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";

const FIX = [path.join(__dirname, "fixtures/doc-angle-1.jpg"), path.join(__dirname, "fixtures/doc-angle-2.jpg")];
// true paper corners in the 1200×1600 fixtures (see scripts/make-scan-fixtures.py)
const TRUE = [[230, 170], [1010, 260], [950, 1420], [140, 1300]];
const HEX = Buffer.from("iloveyoupdf.org").toString("hex").toUpperCase();
const STAMP = /^iloveyoupdf\.org-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/;

async function pdfPagesHaveMark(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => {
    const c = p.node.get(PDFName.of("Contents"));
    const refs = c instanceof PDFArray ? c.asArray() : [c];
    const stream = refs.map((r) => Buffer.from(decodePDFRawStream(doc.context.lookup(r!) as PDFRawStream).decode()).toString("latin1")).join("").toUpperCase();
    return p.node.has(PDFName.of("ILYPLogo")) && !stream.includes(HEX);
  });
}

async function load(page: Page, locale = "pt-BR") {
  await page.goto(`/${locale}/scan-to-pdf`);
  await page.getByTestId("file-input").setInputFiles(FIX);
  await expect(page.getByTestId("scan-page")).toHaveCount(2);
  await expect(page.getByTestId("preview")).toBeVisible();
}

test("scan flow: detect, edit, reorder, single PDF and batch ZIP", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await load(page);
  await expect(page.getByTestId("camera-input")).toHaveAttribute("capture", "environment");

  // page 2 is selected; select page 1 and check auto-detected corners (within 3% of the photo)
  await page.getByRole("button", { name: "Editar página 1" }).click();
  for (let i = 0; i < 4; i++) {
    const style = await page.getByTestId(`corner-${i}`).getAttribute("style");
    const [, l, t] = style!.match(/left: ([\d.]+)%; top: ([\d.]+)%/)!;
    expect(Math.abs((+l / 100) * 1200 - TRUE[i][0])).toBeLessThan(36);
    expect(Math.abs((+t / 100) * 1600 - TRUE[i][1])).toBeLessThan(48);
  }

  // manual corner drag
  const c0 = page.getByTestId("corner-0");
  const before = await c0.getAttribute("style");
  await c0.scrollIntoViewIfNeeded();
  const b = (await c0.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 40, b.y + 30, { steps: 4 });
  await page.mouse.up();
  expect(await c0.getAttribute("style")).not.toBe(before);
  // keyboard nudging also works
  await c0.focus();
  await page.keyboard.press("ArrowRight");

  // rectangular crop keeps the quad axis-aligned
  await page.getByText("Retangular").click();
  const s0 = await page.getByTestId("corner-0").getAttribute("style");
  const s1 = await page.getByTestId("corner-1").getAttribute("style");
  expect(s0!.match(/top: ([\d.]+)%/)![1]).toBe(s1!.match(/top: ([\d.]+)%/)![1]);
  await page.getByText("4 cantos").click();

  // rotate, filters, apply to all
  await page.getByRole("button", { name: "Girar 90°" }).click();
  await page.getByRole("button", { name: "Girar 90°" }).click();
  await page.getByRole("button", { name: "Girar 90°" }).click();
  await page.getByRole("button", { name: "Girar 90°" }).click();
  await page.getByText("Preto e branco", { exact: true }).click();
  await page.getByRole("button", { name: "Aplicar a todas as páginas" }).click();
  await expect(page.getByText("Aplicado a todas.")).toBeVisible();
  await page.getByRole("button", { name: "Editar página 2" }).click();
  await expect(page.getByRole("radio", { name: "Preto e branco", exact: true })).toBeChecked();

  // reorder and delete (add a third page, then remove it)
  await page.getByRole("button", { name: "Mover página 1 para a direita" }).click();
  await page.getByTestId("file-input").setInputFiles(FIX[0]);
  await expect(page.getByTestId("scan-page")).toHaveCount(3);
  await page.getByRole("button", { name: "Excluir página 3" }).click();
  await expect(page.getByTestId("scan-page")).toHaveCount(2);

  // single PDF, Letter
  await page.getByText("Carta").click();
  await page.getByRole("button", { name: "Gerar PDF" }).click();
  const link = page.getByRole("link", { name: /Baixar iloveyoupdf\.org-/ });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(dl.suggestedFilename()).toMatch(new RegExp(STAMP.source + "\\.pdf$"));
  const pdf = new Uint8Array(fs.readFileSync((await dl.path())!));
  const doc = await PDFDocument.load(pdf);
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  expect(await pdfPagesHaveMark(pdf)).toEqual([true, true]);

  // batch: one PDF per image in a ZIP
  await page.getByRole("button", { name: "Escanear outro" }).click();
  await load(page);
  await page.getByText("Um PDF por imagem (ZIP)").click();
  await page.getByText("Compacta").click();
  await page.getByRole("button", { name: "Gerar PDFs" }).click();
  const zl = page.getByRole("link", { name: /Baixar iloveyoupdf\.org-.*\.zip/ });
  await expect(zl).toBeVisible({ timeout: 30_000 });
  const [zd] = await Promise.all([page.waitForEvent("download"), zl.click()]);
  expect(zd.suggestedFilename()).toMatch(new RegExp(STAMP.source + "\\.zip$"));
  const z = fs.readFileSync((await zd.path())!);
  const names = [...z.toString("latin1").matchAll(/PK\x01\x02[\s\S]{42}(iloveyoupdf\.org-[\d_-]+\.pdf)/g)].map((m) => m[1]);
  expect(names).toHaveLength(2);
  expect(names[0]).toMatch(new RegExp(STAMP.source + "-01\\.pdf$"));
  expect(names[1]).toMatch(new RegExp(STAMP.source + "-02\\.pdf$"));
  // each embedded PDF is watermarked
  let off = 0;
  for (let i = 0; i < 2; i++) {
    const nameLen = z.readUInt16LE(off + 26), size = z.readUInt32LE(off + 18);
    const data = new Uint8Array(z.subarray(off + 30 + nameLen, off + 30 + nameLen + size));
    expect(await pdfPagesHaveMark(data)).toEqual([true]);
    off += 30 + nameLen + size;
  }
});

test("home highlights the scanner", async ({ page }) => {
  await page.goto("/en");
  await page.getByRole("link", { name: /Scan paper with your phone/ }).click();
  await expect(page).toHaveURL(/\/en\/scan-to-pdf$/);
  await expect(page.getByRole("heading", { level: 1, name: "Scan to PDF" })).toBeVisible();
});

const devices = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };
for (const theme of ["light", "dark"] as const)
  for (const [device, viewport] of Object.entries(devices))
    test(`screenshot pt-BR scan ${theme} ${device}`, async ({ browser }) => {
      const mobile = device === "mobile";
      const ctx = await browser.newContext({ viewport, colorScheme: theme, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
      const p = await ctx.newPage();
      await p.goto("/pt-BR/scan-to-pdf");
      if (mobile) await expect(p.getByRole("button", { name: "Tirar foto" })).toBeVisible();
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: `screenshots/pt-BR_scan-empty_${theme}_${device}.png`, fullPage: true });
      await p.getByTestId("file-input").setInputFiles(FIX);
      await expect(p.getByTestId("preview")).toBeVisible();
      await p.getByRole("button", { name: "Editar página 1" }).click();
      await p.waitForTimeout(600);
      await p.screenshot({ path: `screenshots/pt-BR_scan-editor_${theme}_${device}.png`, fullPage: true });
      await p.getByText("Um PDF por imagem (ZIP)").click();
      await p.getByRole("button", { name: "Gerar PDFs" }).click();
      await expect(p.getByRole("link", { name: /Baixar/ })).toBeVisible({ timeout: 30_000 });
      await p.screenshot({ path: `screenshots/pt-BR_scan-done_${theme}_${device}.png`, fullPage: true });
      await ctx.close();
    });
