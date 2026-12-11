import { test, expect } from "@playwright/test";
import fs from "fs";
import path from "path";

// Needs the real LibreTranslate behind the site (docker compose service "libretranslate").
const FX = path.resolve(__dirname, "../../tests/fixtures/pt-sample.pdf");

test("translate-pdf turns a Portuguese PDF into English, in place", async ({ page }) => {
  await page.goto("/en/translate-pdf");
  await page.getByTestId("file-input").setInputFiles(FX);
  await page.getByLabel("Document language").selectOption("pt");
  await page.getByLabel("Translate to").selectOption("en");
  await page.getByRole("button", { name: "Translate PDF", exact: true }).click();
  const link = page.getByRole("link", { name: /^Download / }).first();
  await expect(link).toBeVisible({ timeout: 120_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(dl.suggestedFilename()).toBe("pt-sample-en.pdf");
  const bytes = fs.readFileSync((await dl.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  const text = content.items.map((i) => ("str" in i ? i.str : "")).join(" ").toLowerCase();
  expect(text).toContain("cat");
  expect(text).toMatch(/annual report/);
});

test("translate-text API answers JSON for the app", async ({ request }) => {
  const res = await request.post("/api/translate-text", { data: { text: "Bom dia", source: "pt", target: "es" } });
  expect(res.ok()).toBe(true);
  const body = await res.json();
  expect(body.target).toBe("es");
  expect(body.text.toLowerCase()).toContain("buen");
});
