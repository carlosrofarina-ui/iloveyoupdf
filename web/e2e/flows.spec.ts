import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

// Runs real 3-step flows through /api/tools against the running Stirling.
const REPORT = path.resolve(__dirname, "../tests/fixtures/report.pdf");

async function build3(page: Page) {
  await page.goto("/pt-BR/workflows");
  // start from scratch: remove the preloaded steps
  const steps = page.getByTestId("flow-step");
  await expect(steps).toHaveCount(4);
  while (await steps.count()) await page.getByRole("button", { name: /^Remover a etapa 1$/ }).click();
  for (const id of ["repair-pdf", "compress-pdf", "protect-pdf"]) {
    await page.getByLabel("Adicionar etapa").selectOption(id);
    await page.getByRole("button", { name: "Adicionar etapa" }).click();
  }
  await expect(steps).toHaveCount(3);
  await expect(page.getByText("Preencha os campos obrigatórios desta etapa.")).toBeVisible();
  await page.locator("#s2-password").fill("segredo123");
  await page.getByLabel("Nome do fluxo").fill("Reparar, comprimir e proteger");
  await page.getByRole("button", { name: "Salvar" }).click();
}

const encrypted = (b: Buffer) => b.toString("latin1").includes("/Encrypt");

test("flow: 3 steps (repair → compress → protect) on one PDF via Stirling", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await build3(page);
  await page.getByTestId("file-input").setInputFiles(REPORT);
  await page.getByRole("button", { name: "Rodar 3 etapas" }).click();
  const link = page.getByRole("link", { name: /^Baixar report-iloveyoupdf\.pdf/ });
  await expect(link).toBeVisible({ timeout: 150_000 });
  await expect(page.locator('[data-testid="progress"] [data-state="done"]')).toHaveCount(3);
  await page.screenshot({ path: "screenshots/workflows_desktop.png", fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  const out = fs.readFileSync((await dl.path())!);
  expect(out.subarray(0, 5).toString()).toBe("%PDF-");
  expect(encrypted(out)).toBe(true);
  // saved flow survives a reload (without the password)
  await page.reload();
  await expect(page.getByRole("button", { name: "Reparar, comprimir e proteger 3 etapas" })).toBeVisible();
});

test("flow: batch of 2 PDFs gives a ZIP and per-file progress", async ({ page }) => {
  test.setTimeout(180_000);
  await build3(page);
  const pdf = fs.readFileSync(REPORT);
  await page.getByTestId("file-input").setInputFiles([
    { name: "a.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "b.pdf", mimeType: "application/pdf", buffer: pdf },
  ]);
  await expect(page.getByText("Lote: o fluxo roda 2 vezes, uma por arquivo.")).toBeVisible();
  await page.getByRole("button", { name: "Rodar 3 etapas" }).click();
  const zipLink = page.getByRole("link", { name: "Baixar os 2 resultados (ZIP)" });
  await expect(zipLink).toBeVisible({ timeout: 170_000 });
  await expect(page.locator('[data-testid="progress"] tbody tr')).toHaveCount(2);
  await expect(page.locator('[data-testid="progress"] [data-state="done"]')).toHaveCount(6);
  const [dl] = await Promise.all([page.waitForEvent("download"), zipLink.click()]);
  const z = fs.readFileSync((await dl.path())!);
  expect(z.readUInt32LE(0)).toBe(0x04034b50);
  expect(z.toString("latin1")).toContain("01-a-iloveyoupdf.pdf");
  expect(z.toString("latin1")).toContain("02-b-iloveyoupdf.pdf");
});

test("flow: presets load and a broken chain is flagged", async ({ page }) => {
  await page.goto("/en/workflows");
  await page.getByTestId("preset-office-archive").click();
  await expect(page.getByTestId("flow-step")).toHaveCount(2);
  await page.getByLabel("Add step").selectOption("pdf-to-word");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.getByLabel("Add step").selectOption("compress-pdf");
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(page.getByTestId("flow-step").nth(3).getByRole("alert")).toContainText("can't take the previous step's output");
  await expect(page.getByRole("button", { name: "Run 4 steps" })).toBeDisabled();
});

for (const [device, viewport] of Object.entries({ desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } }))
  for (const [locale, scheme] of [["pt-BR", "light"], ["es", "dark"], ["ar", "dark"], ["de", "light"], ["ru", "light"], ["th", "dark"]] as const)
    test(`flow: no horizontal overflow /${locale}/workflows (${device}, ${scheme})`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, colorScheme: scheme });
      const page = await ctx.newPage();
      await page.goto(`/${locale}/workflows`);
      await expect(page.getByTestId("flow-step").first()).toBeVisible();
      const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
      expect(sw).toBeLessThanOrEqual(iw);
      if ((locale === "es" && device === "mobile") || (locale === "pt-BR" && device === "desktop")) await page.screenshot({ path: `screenshots/workflows_${locale}_${device}_${scheme}.png`, fullPage: true });
      await ctx.close();
    });
