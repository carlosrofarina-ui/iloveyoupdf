import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";

// Pacote v3: remover/extrair páginas, PDF→Markdown, celular→computador e idiomas.
const SAMPLE = path.resolve(__dirname, "../../tests/fixtures/sample.pdf"); // 3 páginas
const REPORT = path.resolve(__dirname, "../tests/fixtures/report.pdf");
const pageCount = async (b: Buffer) => (await PDFDocument.load(b)).getPageCount();

async function download(page: Page) {
  const link = page.getByRole("link", { name: /^Download / }).first();
  await expect(link).toBeVisible({ timeout: 60_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync((await dl.path())!) };
}

async function loadPages(page: Page, tool: string) {
  await page.goto(`/en/${tool}`);
  await page.getByTestId("file-input").setInputFiles(SAMPLE);
  await expect(page.getByTestId("page-grid").getByRole("button")).toHaveCount(3, { timeout: 30_000 });
}

test("remove pages by clicking a thumbnail", async ({ page }) => {
  await loadPages(page, "remove-pages");
  await page.getByRole("button", { name: "Page 2", exact: true }).click();
  await expect(page.getByRole("button", { name: "Page 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Remove 1 page" }).click();
  const out = await download(page);
  expect(out.name).toMatch(/-removed\.pdf$/);
  expect(await pageCount(out.bytes)).toBe(2);
});

test("remove pages refuses to remove every page", async ({ page }) => {
  await loadPages(page, "remove-pages");
  await page.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("button", { name: "Remove 3 pages" }).click();
  await expect(page.getByText("You can't remove every page")).toBeVisible();
});

test("extract pages by range, single PDF and ZIP", async ({ page }) => {
  test.setTimeout(90_000);
  await loadPages(page, "extract-pages");
  await page.locator("#pg-range").fill("x-9");
  await expect(page.getByText(/Use page numbers from 1 to 3/)).toBeVisible();
  await page.locator("#pg-range").fill("1,3");
  await expect(page.getByRole("button", { name: "Page 3", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Extract 2 pages" }).click();
  const one = await download(page);
  expect(one.name).toMatch(/-extract\.pdf$/);
  expect(await pageCount(one.bytes)).toBe(2);

  await loadPages(page, "extract-pages");
  await page.locator("#pg-range").fill("1-3");
  await page.getByText("One PDF per page (ZIP)").click();
  await expect(page.getByRole("radio", { name: "One PDF per page (ZIP)" })).toBeChecked();
  await page.getByRole("button", { name: "Extract 3 pages" }).click();
  const zip = await download(page);
  expect(zip.name).toMatch(/-pages\.zip$/);
  expect(zip.bytes.subarray(0, 2).toString()).toBe("PK");
});

test("PDF to Markdown renders headings, lists, table and links", async ({ page }) => {
  await page.goto("/en/pdf-to-markdown");
  await page.getByTestId("file-input").setInputFiles(REPORT);
  const preview = page.getByTestId("md-preview");
  await expect(preview.locator("h1")).toBeVisible({ timeout: 30_000 });
  await expect(preview.locator("ul li").first()).toBeVisible();
  await expect(preview.locator("table")).toBeVisible();
  await expect(preview.locator("a[href^='http']").first()).toBeVisible();
  const md = await download(page);
  expect(md.name).toMatch(/\.md$/);
  expect(md.bytes.toString()).toMatch(/^# /m);
});

test("phone → computer relay with two browser contexts", async ({ browser }) => {
  const desktop = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await desktop.goto("/en/merge-pdf");
  await desktop.getByTestId("relay-start").click();
  await expect(desktop.getByTestId("relay-panel").locator("svg").first()).toBeVisible();
  const href = await desktop.getByTestId("relay-link").getAttribute("href");
  expect(href).toMatch(/\/send\/[a-z2-9]{10}$/);

  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const phone = await phoneCtx.newPage();
  await phone.goto(href!);
  await phone.getByTestId("relay-file-input").setInputFiles(SAMPLE);
  await expect(phone.getByText(/1 file sent/)).toBeVisible({ timeout: 20_000 });

  await expect(desktop.getByTestId("relay-received")).toContainText("sample.pdf", { timeout: 20_000 });
  await expect(desktop.getByText("sample.pdf").first()).toBeVisible();
  await phoneCtx.close();
});

test("expired or unknown relay link shows a friendly page", async ({ page }) => {
  await page.goto("/en/send/abcdefghij");
  await expect(page.getByRole("heading", { name: "This link expired" })).toBeVisible();
});

test("language selector searches and switches to RTL", async ({ page }) => {
  await page.goto("/en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByTestId("locale-button").click();
  await page.getByRole("combobox").fill("arab");
  await page.getByRole("option", { name: /العربية/ }).click();
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");

  await page.getByTestId("locale-button").click();
  await page.getByRole("combobox").fill("japanese");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/ja$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

for (const loc of ["he", "ru", "zh-TW"])
  test(`${loc} home renders translated`, async ({ page }) => {
    const res = await page.goto(`/${loc}`);
    expect(res?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", loc);
  });
