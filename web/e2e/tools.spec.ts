import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

// Runs the real UI against the running site (and, for server tools, the real Stirling).
const FX = path.resolve(__dirname, "../../tests/fixtures");
const fx = (n: string) => path.join(FX, n);

async function runAndDownload(page: Page, button: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  const link = page.getByRole("link", { name: /^Download / }).first();
  await expect(link).toBeVisible({ timeout: 120_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync((await dl.path())!) };
}
const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const jpegSize = (b: Buffer) => {
  for (let i = 2; i < b.length; ) {
    const marker = b[i + 1], len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error("no SOF");
};
const pngSize = (f: string) => { const b = fs.readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

test.describe("browser image tools", () => {
  test("compress-image re-encodes PNG as a JPEG", async ({ page }) => {
    await page.goto("/en/compress-image");
    await page.getByTestId("file-input").setInputFiles(fx("sample.png"));
    const out = await runAndDownload(page, "Compress image");
    expect(isJpeg(out.bytes)).toBe(true);
    expect(out.name).toMatch(/\.jpg$/);
  });

  test("resize-image halves the dimensions", async ({ page }) => {
    await page.goto("/en/resize-image");
    await page.getByTestId("file-input").setInputFiles(fx("sample.png"));
    await page.getByLabel("New size").selectOption("0.5");
    const out = await runAndDownload(page, "Resize image");
    const src = pngSize(fx("sample.png"));
    expect(jpegSize(out.bytes)).toEqual({ w: Math.round(src.w / 2), h: Math.round(src.h / 2) });
  });

  test("convert-to-jpg keeps the dimensions", async ({ page }) => {
    await page.goto("/en/convert-to-jpg");
    await page.getByTestId("file-input").setInputFiles(fx("sample.png"));
    const out = await runAndDownload(page, "Convert to JPG");
    expect(jpegSize(out.bytes)).toEqual(pngSize(fx("sample.png")));
  });

  test("rejects a file type the tool does not accept", async ({ page }) => {
    await page.goto("/en/convert-to-jpg");
    await page.getByTestId("file-input").setInputFiles(fx("sample.pdf"));
    await expect(page.locator("p[role=alert]")).toContainText("sample.pdf");
  });
});

test.describe("UI against real Stirling", () => {
  test.setTimeout(180_000);

  test("compare shows both PDFs side by side with numbered differences", async ({ page }) => {
    await page.goto("/en/compare-pdf");
    await page.getByTestId("compare-input-0").setInputFiles(fx("sample.pdf"));
    await page.getByTestId("compare-input-1").setInputFiles(fx("sample2.pdf"));
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    await expect(page.getByTestId("compare-summary")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("compare-pane-0")).toBeVisible();
    await expect(page.getByTestId("compare-pane-1")).toBeVisible();
    await page.getByRole("button", { name: "Next difference" }).click();
    await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
  });

  test("batch compresses several PDFs, one result per file and a ZIP", async ({ page }) => {
    await page.goto("/en/compress-pdf");
    await page.getByTestId("file-input").setInputFiles([fx("sample.pdf"), fx("sample2.pdf")]);
    await expect(page.getByTestId("batch-hint")).toBeVisible();
    await page.getByRole("button", { name: "Compress PDF", exact: true }).click();
    await expect(page.getByTestId("batch-zip")).toBeVisible({ timeout: 120_000 });
    await expect(page.locator("[data-status=done]")).toHaveCount(2);
    const dl = page.waitForEvent("download");
    await page.getByTestId("batch-zip").click();
    expect((await dl).suggestedFilename()).toBe("iloveyoupdf-compress-pdf.zip");
  });

  test("merge keeps the order chosen in the list", async ({ page }) => {
    await page.goto("/en/merge-pdf");
    await page.getByTestId("file-input").setInputFiles([fx("sample.pdf"), fx("sample2.pdf")]);
    await page.getByRole("button", { name: "Move sample2.pdf up" }).click();
    await expect(page.locator("ol li").first()).toContainText("sample2.pdf");
    const out = await runAndDownload(page, "Merge PDF");
    expect(out.bytes.subarray(0, 4).toString()).toBe("%PDF");
  });

  test("unlock asks for the required password in pt-BR", async ({ page }) => {
    await page.goto("/pt-BR/unlock-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("sample.pdf"));
    await page.getByRole("button", { name: "Desbloquear PDF", exact: true }).click();
    await expect(page.locator("p[role=alert]")).toContainText("Preencha os campos obrigatórios");
  });
});
