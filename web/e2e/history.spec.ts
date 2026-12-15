import { test, expect, type Page } from "@playwright/test";
import path from "path";

// Needs the site with Postgres (DATABASE_URL + AUTH_SECRET) and Stirling (rotate-pdf).
const FX = path.resolve(__dirname, "../../tests/fixtures");
const newEmail = (tag: string) => `${tag}-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.com`;

async function register(page: Page, email: string) {
  await page.goto("/en/register");
  await page.locator('input[name="name"]').fill("Ana Teste");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill("senha-forte-123");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/files$/);
}

test("options draft survives a reload, also without an account", async ({ page }) => {
  await page.goto("/en/watermark");
  await page.getByLabel("Watermark text").fill("RASCUNHO");
  await page.reload();
  await expect(page.getByTestId("options-notice")).toBeVisible();
  await expect(page.getByLabel("Watermark text")).toHaveValue("RASCUNHO");
  await page.getByTestId("options-notice").getByRole("button", { name: "Discard" }).click();
  await expect(page.getByLabel("Watermark text")).toHaveValue("");
});

test("history: records an operation, links the saved file, continues with the same options, deletes", async ({ page }) => {
  test.setTimeout(120_000);
  await register(page, newEmail("ops"));
  await page.goto("/en/rotate-pdf");
  await page.getByLabel("Angle").selectOption("180");
  await page.getByTestId("file-input").setInputFiles(path.join(FX, "sample.pdf"));
  await page.getByRole("button", { name: "Rotate PDF", exact: true }).click();
  await expect(page.getByText("Done.")).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("link", { name: "History" }).last()).toBeVisible();
  await page.getByRole("button", { name: "Save to my files" }).click();
  await expect(page.getByTestId("history-saved")).toBeVisible();

  await page.goto("/en/history");
  const list = page.getByTestId("ops-list");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("sample.pdf");
  await expect(list).toContainText("Completed");
  await expect(list.getByRole("link", { name: "In My files" })).toBeVisible();

  await list.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/en\/rotate-pdf\?resume=/);
  await expect(page.getByTestId("options-notice")).toContainText("restored");
  await expect(page.getByLabel("Angle")).toHaveValue("180");

  await page.goto("/en/history");
  page.once("dialog", (d) => d.accept());
  await page.getByTestId("ops-clear").click();
  await expect(page.getByText("No operations yet.")).toBeVisible();
});
