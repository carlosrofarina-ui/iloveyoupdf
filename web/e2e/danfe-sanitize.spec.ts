import { test, expect } from "@playwright/test";
import fs from "fs";
import { PDFDocument } from "pdf-lib";
import { nfeXml } from "../tests/danfe-fixtures";
import { dirtyPdf } from "../tests/sanitize-fixture";

// Synthetic documents only: fictitious company, valid check digits; never real third-party notes.
test("xml-to-danfe: valid and invalid XMLs → one PDF each, ZIP for the batch, disclaimer shown", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/pt-BR/xml-to-danfe");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("XML para DANFE");
  await expect(page.getByTestId("danfe-disclaimer")).toContainText("não substitui o DANFE oficial");
  await page.getByTestId("danfe-input").setInputFiles([
    { name: "nfe.xml", mimeType: "text/xml", buffer: Buffer.from(nfeXml()) },
    { name: "nfce.xml", mimeType: "text/xml", buffer: Buffer.from(nfeXml({ model: "65", items: 4 })) },
    { name: "velha.xml", mimeType: "text/xml", buffer: Buffer.from(nfeXml({ version: "3.10" })) },
  ]);
  await expect(page.getByTestId("danfe-count")).toHaveText("DANFEs prontos: 2 de 3");
  const list = page.getByTestId("danfe-list");
  await expect(list).toContainText("Só a versão 4.00");
  await expect(list).toContainText("sem valor fiscal");
  const [one] = await Promise.all([page.waitForEvent("download"), list.getByRole("button", { name: "Baixar PDF" }).first().click()]);
  expect(one.suggestedFilename()).toMatch(/^DANFE-NFe-\d{44}\.pdf$/);
  const pdf = await PDFDocument.load(fs.readFileSync((await one.path())!));
  expect(pdf.getPageCount()).toBe(1);
  const [zip] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Baixar todos em ZIP/ }).click()]);
  const z = fs.readFileSync((await zip.path())!);
  expect(z.subarray(0, 2).toString()).toBe("PK");
  expect(z.toString("latin1")).toContain("DANFE-NFCe-");
});

test("xml-to-danfe: English text and RTL in Arabic, no horizontal overflow on mobile", async ({ page }) => {
  await page.goto("/en/xml-to-danfe");
  await expect(page.getByTestId("danfe-disclaimer")).toContainText("does not replace the official DANFE");
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/ar/xml-to-danfe");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("sanitize-pdf: inventory before, Stirling + finishing, report after, valid download", async ({ page }) => {
  await page.goto("/pt-BR/sanitize-pdf");
  await page.getByTestId("sanitize-input").setInputFiles({ name: "sujo.pdf", mimeType: "application/pdf", buffer: Buffer.from(await dirtyPdf()) });
  await expect(page.getByTestId("before-javascript")).toHaveText("2");
  await expect(page.getByTestId("before-embeddedFiles")).toHaveText("1");
  await expect(page.getByTestId("before-links")).toHaveText("1");
  await page.getByTestId("opt-links").uncheck();
  await page.getByTestId("sanitize-run").click();
  await expect(page.getByTestId("sanitize-valid")).toContainText("abre normalmente", { timeout: 120_000 });
  for (const c of ["javascript", "embeddedFiles", "metadata", "xmp"]) await expect(page.getByTestId(`status-${c}`)).toHaveText("Removido");
  await expect(page.getByTestId("status-links")).toHaveText("Mantido");
  await expect(page.getByTestId("after-hidden")).toHaveText("1"); // the hidden layer is reported, not deleted
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("sanitize-download").click()]);
  expect(dl.suggestedFilename()).toBe("sujo-sanitizado.pdf");
  expect((await PDFDocument.load(fs.readFileSync((await dl.path())!))).getPageCount()).toBe(1);
});
