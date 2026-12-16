import { test, expect } from "@playwright/test";
import fs from "fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { makeKey } from "../src/lib/invoice/nfe";
import { bankLineFromBarcode, makeBankBarcode, factorFromDate } from "../src/lib/invoice/boleto";

// Synthetic documents only: made-up company, CNPJ example and computed check digits.
const KEY = makeKey({ uf: "35", yymm: "2612", cnpj: "11222333000181", model: "55", series: 1, number: 1234 });
const LINE = bankLineFromBarcode(makeBankBarcode("341", factorFromDate("2027-01-10")!, 18990, "1090000012345678901234567"));

async function danfePdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const lines = [
    "RECEBEMOS DE EMPRESA EXEMPLO DE TESTES LTDA OS PRODUTOS CONSTANTES DA NOTA FISCAL",
    "EMPRESA EXEMPLO DE TESTES LTDA",
    "DANFE DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRONICA",
    "CHAVE DE ACESSO",
    KEY.replace(/(.{4})/g, "$1 ").trim(),
    "CNPJ 11.222.333/0001-81",
    "DESTINATARIO / REMETENTE",
    "CLIENTE FICTICIO 529.982.247-25 DATA DA EMISSAO 10/12/2026",
    "VALOR TOTAL DA NOTA 1.234,56",
  ];
  lines.forEach((l, i) => page.drawText(l, { x: 40, y: 800 - i * 24, size: 10, font }));
  return Buffer.from(await doc.save());
}

test("invoice reader: DANFE PDF and typed boleto → table → XLSX/CSV", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/pt-BR/invoice-reader");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Notas e boletos");

  await page.getByTestId("invoice-input").setInputFiles({ name: "nota.pdf", mimeType: "application/pdf", buffer: await danfePdf() });
  await expect(page.getByTestId("invoice-count")).toHaveText("1 documento");
  const table = page.getByTestId("invoice-table");
  await expect(table.getByLabel("Número 1")).toHaveValue("1234");
  await expect(table.getByLabel("Valor (R$) 1")).toHaveValue("1234.56");
  await expect(table.getByLabel("Emitente / beneficiário 1")).toHaveValue("EMPRESA EXEMPLO DE TESTES LTDA");
  await expect(table.getByLabel("CNPJ/CPF destinatário 1")).toHaveValue("529.982.247-25");

  // invalid DV is refused with a reason, the valid line becomes a row
  const bad = LINE.slice(0, 9) + ((Number(LINE[9]) + 1) % 10) + LINE.slice(10);
  await page.getByLabel("Digite ou cole códigos").fill(`${bad}\n${LINE}`);
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByText("dígito verificador não confere")).toBeVisible();
  await expect(page.getByTestId("invoice-count")).toHaveText("2 documentos");
  await expect(table.getByLabel("Vencimento 2")).toHaveValue("2027-01-10");
  await expect(table.getByLabel("Banco 2")).toHaveValue("341 Itaú Unibanco");
  // the same code again is not duplicated
  await page.getByLabel("Digite ou cole códigos").fill(LINE);
  await page.getByRole("button", { name: "Adicionar" }).click();
  await expect(page.getByTestId("invoice-count")).toHaveText("2 documentos");

  // editing marks the cell as manual
  await table.getByLabel("Emitente / beneficiário 2").fill("Escola Fictícia");

  const [xlsx] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Baixar XLSX" }).click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^notas-boletos-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const bytes = fs.readFileSync((await xlsx.path())!);
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.toString("latin1")).toContain("<v>1234.56</v>");

  const [csv] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Baixar CSV" }).click()]);
  const text = fs.readFileSync((await csv.path())!, "utf8");
  expect(text).toContain("1234,56");
  expect(text).toContain("Escola Fictícia");
  expect(text).toContain("10/01/2027");
});

test("invoice reader: Brazil focus explained in English, RTL layout in Hebrew", async ({ page }) => {
  await page.goto("/en/invoice-reader");
  await expect(page.getByText("Built for Brazilian documents")).toBeVisible();
  await page.goto("/he/invoice-reader");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});
