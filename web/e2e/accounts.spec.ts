import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";

// Needs the site with Postgres (DATABASE_URL + AUTH_SECRET). Stirling is not used.
const FX = path.resolve(__dirname, "../../tests/fixtures");
const PASSWORD = "senha-forte-123";
const newEmail = (tag: string) => `${tag}-${Date.now()}-${Math.round(Math.random() * 1e6)}@example.com`;

async function register(page: Page, email: string) {
  await page.goto("/en/register");
  await page.locator('input[name="name"]').fill("Ana Teste");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/files$/);
}

async function pdfWithText(text: string): Promise<Buffer> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText(text, { x: 50, y: 700, size: 14, font });
  return Buffer.from(await doc.save());
}

test("sign up, sign out, wrong password, sign in", async ({ page }) => {
  const email = newEmail("login");
  await register(page, email);
  await page.getByTestId("account-menu").click();
  await expect(page.getByRole("menu")).toContainText(email);
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();

  await page.goto("/en/files");
  await expect(page).toHaveURL(/\/en\/login\?next=/);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill("wrong-pass-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(/^Wrong e-mail or password/)).toBeVisible();
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/files$/);

  // same e-mail can't register twice
  const dup = await page.request.post("/api/account/register", { data: { email, password: PASSWORD }, headers: { origin: new URL(page.url()).origin } });
  expect(dup.status()).toBe(409);
});

test("history: save a tool result, search by text, delete; nothing without login", async ({ page, browser }) => {
  await register(page, newEmail("hist"));
  // a browser-only tool, then "Save to my files"
  await page.goto("/en/compress-image");
  await page.getByTestId("file-input").setInputFiles(path.join(FX, "sample.png"));
  await page.getByRole("button", { name: "Compress image", exact: true }).click();
  await page.getByRole("button", { name: "Save to my files" }).click();
  await expect(page.getByTestId("history-saved")).toBeVisible();

  // a PDF with text, saved through the API (same session)
  const origin = new URL(page.url()).origin;
  const up = await page.request.post("/api/history", {
    headers: { origin },
    multipart: { file: { name: "contrato.pdf", mimeType: "application/pdf", buffer: await pdfWithText("Clausula secreta abacaxi") }, tool: "ocr-pdf" },
  });
  expect(up.status()).toBe(201);

  await page.goto("/en/files");
  const list = page.getByTestId("files-list");
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await page.getByTestId("files-search").fill("abacaxi");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("contrato.pdf");
  await expect(list).toContainText("abacaxi");

  // download works
  const [dl] = await Promise.all([page.waitForEvent("download"), list.getByRole("link", { name: "Download contrato.pdf" }).click()]);
  expect(fs.readFileSync((await dl.path())!).subarray(0, 5).toString()).toBe("%PDF-");

  page.once("dialog", (d) => d.accept());
  await list.getByRole("button", { name: "Delete contrato.pdf" }).click();
  await expect(page.getByText('No file matches "abacaxi".')).toBeVisible();

  // cross-site write is refused (CSRF) and anonymous users get nothing
  const evil = await page.request.post("/api/history", { headers: { origin: "https://evil.example" }, multipart: { file: { name: "x.txt", mimeType: "text/plain", buffer: Buffer.from("x") } } });
  expect(evil.status()).toBe(403);
  const anon = await browser.newContext();
  expect((await anon.request.get(`${origin}/api/history`)).status()).toBe(401);
  const anonPage = await anon.newPage();
  await anonPage.goto(`${origin}/en/compress-image`);
  await anonPage.getByTestId("file-input").setInputFiles(path.join(FX, "sample.png"));
  await anonPage.getByRole("button", { name: "Compress image", exact: true }).click();
  await expect(anonPage.getByRole("link", { name: /^Download / })).toBeVisible();
  await expect(anonPage.getByRole("button", { name: "Save to my files" })).toHaveCount(0);
  await anon.close();
});

test("signature request end to end: owner and a signer without an account", async ({ page, browser }) => {
  await register(page, newEmail("owner"));
  await page.goto("/en/sign-requests");
  await page.getByTestId("sign-file").setInputFiles(path.join(FX, "pt-sample.pdf"));
  const sheet = page.getByTestId("field-page");
  await expect(sheet).toBeVisible();
  const box = (await sheet.boundingBox())!;
  await sheet.click({ position: { x: box.width * 0.5, y: box.height * 0.75 } });
  await expect(page.getByTestId("sign-field")).toHaveCount(1);
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByTestId("sign-link").first().inputValue();
  expect(link).toMatch(/\/en\/s\/[\w-]{20,}$/);
  await expect(page.getByTestId("sign-status").first()).toHaveText("Waiting for signature");

  // second, anonymous context = the signer
  const signerCtx = await browser.newContext();
  const signer = await signerCtx.newPage();
  await signer.goto(link);
  await expect(signer.getByTestId("sign-field")).toHaveCount(1);
  await signer.getByLabel("Your full name").fill("Maria Assinante");
  const pad = signer.locator("canvas[aria-describedby='sig-d']");
  const pb = (await pad.boundingBox())!;
  await signer.mouse.move(pb.x + 30, pb.y + pb.height / 2);
  await signer.mouse.down();
  for (let i = 1; i <= 12; i++) await signer.mouse.move(pb.x + 30 + i * 25, pb.y + pb.height / 2 + (i % 2 ? -20 : 20));
  await signer.mouse.up();
  await signer.getByRole("button", { name: "Sign document" }).click();
  await expect(signer.getByTestId("signer-status")).toContainText("Done");
  // the link works once
  await signer.reload();
  await expect(signer.getByTestId("signer-status")).toContainText("already been signed");
  await signerCtx.close();

  await page.reload();
  await expect(page.getByTestId("sign-status").first()).toHaveText("Signed");
  await expect(page.getByTestId("sign-requests")).toContainText("Signed by Maria Assinante");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download signed PDF" }).first().click()]);
  const bytes = fs.readFileSync((await dl.path())!);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  expect(doc.numPages).toBe(2);
  const audit = (await (await doc.getPage(2)).getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
  expect(audit).toContain("Maria Assinante");
  expect(audit).toMatch(/SHA-256 original\s+[0-9a-f]{64}/);
  expect(audit).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
});

test("delete my account: wrong password refused, then account and files gone, cross-site DELETE blocked", async ({ page }) => {
  const email = newEmail("erase");
  await register(page, email);
  const origin = new URL(page.url()).origin;
  // CSRF: a DELETE from another site is refused before anything happens
  const csrf = await page.request.delete("/api/account/me", { data: { password: PASSWORD }, headers: { origin: "https://evil.example" } });
  expect(csrf.status()).toBe(403);

  const box = page.getByTestId("delete-account");
  await box.scrollIntoViewIfNeeded();
  await box.getByRole("button", { name: "I want to delete my account" }).click();
  await page.getByTestId("delete-account-input").fill("wrong-pass-1");
  await page.getByTestId("delete-account-submit").click();
  await expect(box.getByRole("alert")).toHaveText("Wrong password.");
  await page.getByTestId("delete-account-input").fill(PASSWORD);
  await page.getByTestId("delete-account-submit").click();
  await expect(page).toHaveURL(/\/en\?account=deleted$/);

  // signed out, and the credentials no longer work
  expect((await page.request.get("/api/history")).status()).toBe(401);
  const again = await page.request.post("/api/account/register", { data: { email, password: PASSWORD }, headers: { origin } });
  expect(again.status()).toBe(201);
});
