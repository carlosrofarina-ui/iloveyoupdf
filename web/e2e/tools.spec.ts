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

  test("compare shows the text diff of two PDFs", async ({ page }) => {
    await page.goto("/en/compare-pdf");
    await page.getByTestId("file-input").setInputFiles([fx("sample.pdf"), fx("sample2.pdf")]);
    await page.getByRole("button", { name: "Compare PDFs", exact: true }).click();
    await expect(page.getByText("Done.")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/Green lines exist only in the second file/)).toBeVisible();
    expect(await page.locator("pre div").count()).toBeGreaterThan(1);
  });

  test("merge keeps the order chosen in the list", async ({ page }) => {
    await page.goto("/en/merge-pdf");
    await page.getByTestId("file-input").setInputFiles([fx("sample.pdf"), fx("sample2.pdf")]);
    await page.getByRole("button", { name: "Move sample2.pdf up" }).click();
    await expect(page.locator("ol li").first()).toContainText("sample2.pdf");
    const out = await runAndDownload(page, "Merge PDF");
    expect(out.bytes.subarray(0, 4).toString()).toBe("%PDF");
  });

  test("sign stamps a drawn signature", async ({ page }) => {
    await page.goto("/en/sign-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("sample.pdf"));
    await page.getByRole("button", { name: "Sign PDF", exact: true }).click();
    await expect(page.locator("p[role=alert]")).toContainText("Draw your signature");
    const box = (await page.locator("canvas").boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 100, { steps: 10 });
    await page.mouse.up();
    const out = await runAndDownload(page, "Sign PDF");
    expect(out.bytes.subarray(0, 4).toString()).toBe("%PDF");
  });

  test("unlock asks for the required password in pt-BR", async ({ page }) => {
    await page.goto("/pt-BR/unlock-pdf");
    await page.getByTestId("file-input").setInputFiles(fx("sample.pdf"));
    await page.getByRole("button", { name: "Desbloquear PDF", exact: true }).click();
    await expect(page.locator("p[role=alert]")).toContainText("Preencha os campos obrigatórios");
  });
});
