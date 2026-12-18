import { test, expect } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
test("CAD local: PDF page → mm DXF → vector PDF", async ({ page }) => {
  const uploads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/tools/")) uploads.push(r.url());
  });
  const pdf = await PDFDocument.create();
  pdf.addPage();
  pdf.addPage().drawLine({ start: { x: 0, y: 0 }, end: { x: 72, y: 36 } });
  await page.goto("/pt-BR/pdf-to-dxf");
  await page
    .getByTestId("file-input")
    .setInputFiles({
      name: "plan.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(await pdf.save()),
    });
  await page.getByTestId("convert-run").click();
  await expect(page.locator("p[role=alert]")).toContainText("escaneados");
  await page.getByRole("spinbutton").fill("2");
  async function convert() {
    await page.getByTestId("convert-run").click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("download-main").click(),
    ]);
    return readFileSync(await file.path());
  }
  const dxf = await convert();
  expect(dxf.toString()).toContain("25.40000");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/he/dxf-to-pdf");
  await page
    .getByTestId("file-input")
    .setInputFiles({
      name: "plan.dxf",
      mimeType: "image/vnd.dxf",
      buffer: dxf,
    });
  await expect(page.getByText("C_000000")).toBeVisible();
  expect((await PDFDocument.load(await convert())).getPageCount()).toBe(1);
  expect(uploads).toEqual([]);
});
