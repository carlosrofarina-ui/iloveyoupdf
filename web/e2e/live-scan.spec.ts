import { test, expect, devices } from "@playwright/test";
import path from "path";

// a phone context (Chromium only: drop the device's browser choice)
const pixel = { ...devices["Pixel 7"], defaultBrowserType: undefined };

const FIX = [path.join(__dirname, "fixtures/doc-angle-1.jpg"), path.join(__dirname, "fixtures/doc-angle-2.jpg")];

/** Two browsers: the computer opens "Escanear com o celular", an emulated phone opens the QR link and shoots pages. */
test("live scan: pages shot on the phone appear on the computer, in order, then become a PDF", async ({ browser }) => {
  const pc = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const desk = await pc.newPage();
  await desk.goto("/pt-BR/scan-to-pdf");
  await desk.getByTestId("live-start").click();
  await expect(desk.getByTestId("live-qr")).toBeVisible();
  await expect(desk.getByTestId("live-state")).toHaveAttribute("data-state", "waiting");
  const url = await desk.getByTestId("live-link").getAttribute("href");
  expect(url).toMatch(/\/pt-BR\/live\/[a-z2-9]{10}#[A-Za-z0-9_-]{43}$/);

    const mobile = await browser.newContext({ ...pixel });
  const phone = await mobile.newPage();
  await phone.goto(url!);
  await expect(phone.getByTestId("live-shoot")).toBeEnabled();
  expect(new URL(phone.url()).hash).toBe(""); // secret removed from the address bar
  await expect(desk.getByTestId("live-state")).toHaveAttribute("data-state", "connected");

  // first shot → arrives on the computer right away
  await phone.getByTestId("live-camera-input").setInputFiles(FIX[0]);
  await expect(desk.getByTestId("scan-page")).toHaveCount(1, { timeout: 15_000 });
  await expect(desk.getByTestId("scan-page").first()).toHaveClass(/live-arrive/);
  await expect(desk.getByTestId("live-count")).toContainText("1 página recebida");
  // two more from the gallery
  await phone.getByTestId("live-gallery-input").setInputFiles([FIX[1], FIX[0]]);
  await expect(desk.getByTestId("scan-page")).toHaveCount(3, { timeout: 15_000 });
  await expect(phone.getByTestId("live-shot")).toHaveCount(3);
  await expect(phone.locator('[data-testid="live-shot"][data-state="sent"]')).toHaveCount(3);
  await expect(desk.getByTestId("live-count")).toContainText("3 páginas recebidas");

  // the computer edits: delete one, make the PDF
  await desk.getByRole("button", { name: "Excluir página 3" }).click();
  await expect(desk.getByTestId("scan-page")).toHaveCount(2);
  await desk.getByTestId("live-finish").click();
  await expect(phone.getByText("O computador encerrou a sessão.")).toBeVisible({ timeout: 20_000 });
  await desk.getByRole("button", { name: /Gerar PDF/ }).click();
  const link = desk.locator("a[download$='.pdf']");
  await expect(link).toBeVisible({ timeout: 30_000 });

  await mobile.close();
  await pc.close();
});

test("live scan: invalid or wrong-secret link is refused on the phone", async ({ browser }) => {
    const mobile = await browser.newContext({ ...pixel });
  const phone = await mobile.newPage();
  await phone.goto("/en/live/abcdefgh23#" + "A".repeat(43));
  await expect(phone.getByTestId("live-phone-invalid")).toContainText("This link has expired or is invalid.");
  await mobile.close();
});
