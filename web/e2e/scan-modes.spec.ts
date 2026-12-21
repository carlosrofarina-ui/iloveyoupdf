import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

const FIX = [path.join(__dirname, "fixtures/doc-angle-1.jpg"), path.join(__dirname, "fixtures/doc-angle-2.jpg")];

async function load(page: Page, files = FIX, locale = "pt-BR") {
  await page.goto(`/${locale}/scan-to-pdf`);
  await page.getByTestId("file-input").setInputFiles(files);
  await expect(page.getByTestId("preview")).toBeVisible();
}
async function make(page: Page, timeout = 60_000) {
  await page.getByRole("button", { name: /^Gerar PDF|^Gerar \d+ PDFs/ }).click();
  const link = page.getByRole("link", { name: /^Baixar / }).first();
  await expect(link).toBeVisible({ timeout });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return new Uint8Array(fs.readFileSync((await dl.path())!));
}
const pdf = (b: Uint8Array) => PDFDocument.load(b);

test("scan modes: ID puts front and back on one A4 page", async ({ page }) => {
  await load(page);
  await page.getByTestId("mode-id").click();
  const doc = await pdf(await make(page));
  expect(doc.getPageCount()).toBe(1);
  const { width, height } = doc.getPage(0).getSize();
  expect(Math.round(width)).toBe(595); expect(Math.round(height)).toBe(842);
});

test("scan modes: book splits an open spread into two pages", async ({ page }) => {
  await load(page, [FIX[0]]);
  await page.getByTestId("mode-book").click();
  const doc = await pdf(await make(page));
  expect(doc.getPageCount()).toBe(2);
});

test("scan modes: receipt is a black & white strip the size of the paper", async ({ page }) => {
  await load(page, [FIX[0]]);
  await page.getByTestId("mode-receipt").click();
  await expect(page.getByRole("radio", { name: "Preto e branco", exact: true })).toBeChecked();
  const doc = await pdf(await make(page));
  const { width, height } = doc.getPage(0).getSize();
  expect(Math.round(width) === 595 && Math.round(height) === 842).toBe(false); // "fit", not A4
});

test("scan modes: whiteboard filter and shadow/finger removal change the preview", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await load(page, [FIX[0]]);
  const prev = () => page.getByTestId("preview").getAttribute("src");
  const a = await prev();
  await page.getByTestId("mode-whiteboard").click();
  await expect.poll(prev).not.toBe(a);
  const b = await prev();
  await page.getByTestId("deshadow").check();
  await expect.poll(prev).not.toBe(b);
  await page.screenshot({ path: "screenshots/scan-modes_desktop.png", fullPage: true });
});

test("scan modes: OCR right after scanning gives a searchable PDF (Stirling)", async ({ page }) => {
  test.setTimeout(240_000);
  // a "photo" of a page with real words: dark desk, white sheet, large black text
  await page.goto("/pt-BR/scan-to-pdf");
  const url = await page.evaluate(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 1200, height: 1600 });
    const x = c.getContext("2d")!;
    x.fillStyle = "#5b4636"; x.fillRect(0, 0, 1200, 1600);
    x.fillStyle = "#fafafa"; x.fillRect(120, 120, 960, 1360);
    x.fillStyle = "#111"; x.font = "bold 64px Arial, sans-serif";
    ["INVOICE NUMBER 2041", "TOTAL AMOUNT 380", "THANK YOU VERY MUCH"].forEach((l, i) => x.fillText(l, 180, 320 + i * 140));
    return c.toDataURL("image/jpeg", 0.92);
  });
  await page.getByTestId("file-input").setInputFiles({ name: "invoice.jpg", mimeType: "image/jpeg", buffer: Buffer.from(url.split(",")[1], "base64") });
  await expect(page.getByTestId("preview")).toBeVisible();
  await page.getByTestId("ocr").check();
  await page.getByRole("combobox").last().selectOption("eng");
  const bytes = await make(page, 200_000);
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const text = (await (await doc.getPage(1)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
  expect(text.toUpperCase()).toContain("INVOICE");
  expect(text).not.toContain("iloveyoupdf.org"); // logo has no duplicate text layer
});

for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } }))
  for (const [locale, scheme] of [["pt-BR", "light"], ["es", "dark"], ["he", "light"], ["fi", "dark"], ["vi", "light"]] as const)
    test(`scan modes: no horizontal overflow /${locale}/scan-to-pdf (${device}, ${scheme})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme });
      const page = await ctx.newPage();
      await load(page, [FIX[0]], locale);
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      expect(sw).toBeLessThanOrEqual(iw);
      if (locale === "es" && device === "mobile") await page.screenshot({ path: `screenshots/scan-modes_${locale}_${device}_${scheme}.png`, fullPage: true });
      await ctx.close();
    });
