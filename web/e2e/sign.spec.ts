import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream, degrees, rgb, StandardFonts } from "pdf-lib";
import { placementMatrix, type PageGeom } from "../src/lib/sign/geometry";

async function fixture(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const a4 = doc.addPage([595.28, 841.89]);
  a4.drawText("Contrato de prestação de serviços".normalize("NFD").replace(/[̀-ͯ]/g, ""), { x: 60, y: 760, size: 20, font, color: rgb(0.1, 0.15, 0.22) });
  for (let i = 0; i < 24; i++) a4.drawRectangle({ x: 60, y: 700 - i * 22, width: 470 - (i % 4) * 40, height: 8, color: rgb(0.85, 0.87, 0.9) });
  a4.drawLine({ start: { x: 320, y: 130 }, end: { x: 530, y: 130 }, thickness: 1 });
  const letter = doc.addPage([612, 792]);
  letter.setRotation(degrees(90));
  letter.drawText("Anexo", { x: 60, y: 700, size: 24, font });
  return Buffer.from(await doc.save());
}

async function matrices(bytes: Uint8Array, index: number) {
  const doc = await PDFDocument.load(bytes);
  const c = doc.getPage(index).node.get(PDFName.of("Contents"));
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  const text = refs.map((r) => {
    const s = doc.context.lookup(r!);
    return s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : "";
  }).join("\n");
  return [...text.matchAll(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s*\/Sig-?\w* Do/g)].map((m) => m.slice(1, 7).map(Number));
}

async function open(page: Page, locale = "pt-BR") {
  await page.goto(`/${locale}/sign-pdf`);
  await page.getByTestId("file-input").setInputFiles({ name: "contrato.pdf", mimeType: "application/pdf", buffer: await fixture() });
  await expect(page.getByTestId("page")).toBeVisible();
}

async function drawSignature(page: Page) {
  await page.getByTestId("pad").scrollIntoViewIfNeeded();
  const pad = (await page.getByTestId("pad").boundingBox())!;
  await page.mouse.move(pad.x + 30, pad.y + pad.height * 0.7);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(pad.x + 30 + i * 22, pad.y + pad.height * (0.5 + 0.25 * Math.sin(i)), { steps: 2 });
  await page.mouse.up();
}

/** Fractions of the page currently covered by the (unrotated) object. */
async function placed(page: Page, i = 0) {
  const p = (await page.getByTestId("page").boundingBox())!;
  const o = (await page.getByTestId("placed").nth(i).boundingBox())!;
  return { x: (o.x - p.x) / p.width, y: (o.y - p.y) / p.height, w: o.width / p.width, h: o.height / p.height };
}

test("sign: draw, drag, resize, keyboard, copy to pages and generate at the exact spot", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await open(page);
  await drawSignature(page);
  await page.getByRole("button", { name: "Colocar no documento" }).click();
  const obj = page.getByTestId("placed");
  await expect(obj).toHaveCount(1);

  // drag
  const before = await placed(page);
  const b = (await obj.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2 + 90, { steps: 6 });
  await page.mouse.up();
  const moved = await placed(page);
  expect(moved.x).toBeGreaterThan(before.x + 0.05);
  expect(moved.y).toBeGreaterThan(before.y + 0.03);
  expect(moved.w).toBeCloseTo(before.w, 3);

  // resize from the bottom-right handle keeps the aspect ratio
  const h = (await page.getByTestId("handle-2").boundingBox())!;
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + h.width / 2 + 80, h.y + h.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  const sized = await placed(page);
  expect(sized.w).toBeGreaterThan(moved.w + 0.03);
  expect(sized.x).toBeCloseTo(moved.x, 2);
  expect(sized.w / sized.h).toBeCloseTo(moved.w / moved.h, 1);

  // keyboard: move right 1% and grow
  await obj.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  const kb = await placed(page);
  expect(kb.x).toBeCloseTo(sized.x + 0.01, 2);
  expect(kb.w).toBeGreaterThan(sized.w);

  // typed date on page 1, then signature copied to every page
  await page.getByRole("button", { name: "Adicionar data de hoje" }).click();
  await expect(obj).toHaveCount(2);
  await obj.first().click();
  await page.getByRole("button", { name: "Aplicar em todas as páginas" }).click();
  await page.getByRole("button", { name: "Ir para a página 2" }).click();
  await expect(page.getByTestId("placed")).toHaveCount(1);
  await page.getByRole("button", { name: "Ir para a página 1" }).click();
  await expect(page.getByTestId("placed")).toHaveCount(2);
  const final = await placed(page, 0);

  // generate and check the image matrix in the PDF
  await page.getByRole("button", { name: "Gerar PDF assinado" }).click();
  const link = page.getByRole("link", { name: "Baixar contrato-assinado.pdf" });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const [dl] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(dl.suggestedFilename()).toBe("contrato-assinado.pdf");
  const out = new Uint8Array(fs.readFileSync((await dl.path())!));
  const doc = await PDFDocument.load(out);
  expect(doc.getPageCount()).toBe(2);
  const p0 = await matrices(out, 0);
  expect(p0).toHaveLength(2);
  const A4: PageGeom = { x0: 0, y0: 0, width: 595.28, height: 841.89, rotate: 0 };
  const want = placementMatrix(A4, { ...final, angle: 0 });
  p0[0].forEach((n, i) => expect(Math.abs(n - want[i])).toBeLessThan(2)); // within 2 pt
  // page 2 is rotated 90°: same displayed spot, counter-rotated image
  const p1 = await matrices(out, 1);
  expect(p1).toHaveLength(1);
  const want1 = placementMatrix({ x0: 0, y0: 0, width: 612, height: 792, rotate: 90 }, { ...final, angle: 0 });
  p1[0].forEach((n, i) => expect(Math.abs(n - want1[i])).toBeLessThan(3));

  // the drawn signature was saved on this device
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("ilyp.signatures") ?? "[]").length)).toBe(1);
});

test("sign: typed signature and image input", async ({ page }) => {
  await page.goto("/en/sign-pdf");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
  await page.getByTestId("file-input").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png });
  await expect(page.getByTestId("page")).toBeVisible();
  await expect(page.getByText("Page 1 of 1")).toBeVisible();
  await page.getByRole("tab", { name: "Type" }).click();
  await page.getByLabel("Your name").fill("Ana Souza");
  await page.getByRole("button", { name: "Place on document" }).click();
  await expect(page.getByTestId("placed")).toHaveCount(1);
  await page.getByRole("button", { name: "Create signed PDF" }).click();
  await expect(page.getByRole("link", { name: "Download photo-assinado.pdf" })).toBeVisible();
});

const devices = { desktop: { width: 1440, height: 1000 }, mobile: { width: 390, height: 844 } };
for (const theme of ["light", "dark"] as const)
  for (const [device, viewport] of Object.entries(devices))
    test(`sign screenshot pt-BR ${theme} ${device}`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, colorScheme: theme, deviceScaleFactor: device === "mobile" ? 2 : 1 });
      const page = await ctx.newPage();
      await open(page);
      await drawSignature(page);
      await page.getByRole("button", { name: "Colocar no documento" }).click();
      await expect(page.getByTestId("placed")).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      await page.getByTestId("page").scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `screenshots/pt-BR_sign-editor_${theme}_${device}.png`, fullPage: true });
      await ctx.close();
    });
