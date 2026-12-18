import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";

// Image conversions run in the browser (src/lib/convert): nothing is uploaded.
test.setTimeout(90_000);
const FX = path.join(__dirname, "../../tests/fixtures");
const fx = (n: string) => path.join(FX, n);

async function convert(page: Page, url: string, files: string[], before?: () => Promise<void>) {
  const uploads: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/api/tools/")) uploads.push(r.url()); });
  await page.goto(url);
  await page.getByTestId("file-input").setInputFiles(files);
  if (before) await before();
  await page.getByTestId("convert-run").click();
  await expect(page.getByTestId("convert-results")).toBeVisible({ timeout: 60_000 });
  expect(uploads, "no upload to the server").toEqual([]);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-main").click()]);
  return { name: dl.suggestedFilename(), data: fs.readFileSync((await dl.path())!) };
}

const magic = (b: Buffer) => b.subarray(0, 4).toString("hex");
/** Entry names of a store-only ZIP (central directory). */
const zipNames = (b: Buffer) => {
  const names: string[] = [];
  for (let i = b.indexOf("PK\x01\x02"); i >= 0; i = b.indexOf("PK\x01\x02", i + 4)) names.push(b.toString("utf8", i + 46, i + 46 + b.readUInt16LE(i + 28)));
  return names;
};

test("HEIC → PDF: every image of the HEIC becomes a page (libheif WASM)", async ({ page }) => {
  const out = await convert(page, "/pt-BR/heic-to-pdf", [fx("sample.heic")]);
  expect(out.name).toBe("sample.pdf");
  const doc = await PDFDocument.load(out.data);
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 200 });
});

test("HEIC → JPG in bulk gives JPGs and a ZIP", async ({ page }) => {
  const out = await convert(page, "/en/heic-to-jpg", [fx("sample.heic")]);
  expect(out.name).toBe("iloveyoupdf-heic-to-jpg.zip");
  expect(zipNames(out.data)).toEqual(["sample-1.jpg", "sample-2.jpg"]);
  await expect(page.getByText("Done: 2 files")).toBeVisible();
});

test("WebP → PNG and WebP → PDF", async ({ page }) => {
  const png = await convert(page, "/es/webp-to-png", [fx("sample.webp")]);
  expect(png.name).toBe("sample.png");
  expect(magic(png.data)).toBe("89504e47");
  expect(png.data.readUInt32BE(16)).toBe(300);
  const pdf = await convert(page, "/es/webp-to-pdf", [fx("sample.webp"), fx("sample.webp")]);
  expect((await PDFDocument.load(pdf.data)).getPageCount()).toBe(2);
});

test("TIFF → PDF: multipage LZW and CCITT G4 in one PDF", async ({ page }) => {
  const out = await convert(page, "/pt-BR/tiff-to-pdf", [fx("sample.tiff"), fx("sample-g4.tiff")]);
  expect(out.name).toBe("iloveyoupdf-tiff.pdf");
  expect((await PDFDocument.load(out.data)).getPageCount()).toBe(4);
});

test("PDF → PNG: chosen pages at the chosen DPI, in a ZIP", async ({ page }) => {
  const out = await convert(page, "/pt-BR/pdf-to-png", [fx("sample.pdf")], async () => {
    await expect(page.getByText("3 páginas escolhidas")).toBeVisible();
    await page.getByLabel("Páginas").fill("9");
    await expect(page.getByText(/Páginas inválidas/).first()).toBeVisible();
    await page.getByLabel("Páginas").fill("3,1");
    await expect(page.getByText("2 páginas escolhidas")).toBeVisible();
    await page.getByLabel("Resolução").selectOption("72");
  });
  expect(zipNames(out.data)).toEqual(["sample-3.png", "sample-1.png"]);
});

test("PDF → SVG: page image plus real text", async ({ page }) => {
  const out = await convert(page, "/en/pdf-to-svg", [fx("sample.pdf")], async () => {
    await expect(page.getByTestId("svg-note")).toBeVisible();
    await page.getByLabel("Pages").fill("1");
    await expect(page.getByText("1 page selected")).toBeVisible();
  });
  expect(out.name).toBe("sample-1.svg");
  const svg = out.data.toString("utf8");
  expect(svg).toContain("<svg");
  expect(svg).toContain('<image href="data:image/png;base64,');
  expect(svg).toMatch(/<text [^>]+>[^<]*\w/);
});

test("RTL and dark mode: Hebrew page lays out right-to-left without overflow", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/he/heic-to-jpg");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("convert-run")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
