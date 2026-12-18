import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import { PDFDocument, PDFName, PDFString, StandardFonts, concatTransformationMatrix, drawObject, popGraphicsState, pushGraphicsState, rgb, type PDFRef } from "pdf-lib";

/** File names from a ZIP's central directory. */
function unzipNames(z: Uint8Array): string[] {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const out: string[] = [];
  for (let i = 0; i + 46 <= z.length; i++) {
    if (v.getUint32(i, true) !== 0x02014b50) continue;
    const n = v.getUint16(i + 28, true);
    out.push(new TextDecoder().decode(z.subarray(i + 46, i + 46 + n)));
    i += 45 + n;
  }
  return out;
}

/** Pages: "text:<s>" (a line of real text), "blank", "noise" (blank scan with dust/edge), "big" (a heavy random image). */
async function makePdf(spec: string[], outline?: { title: string; page: number; kids?: { title: string; page: number }[] }[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const s of spec) {
    const p = doc.addPage([595, 842]);
    if (s.startsWith("text:")) p.drawText(s.slice(5), { x: 60, y: 700, size: 18, font });
    if (s === "noise") {
      p.drawRectangle({ x: 0, y: 0, width: 8, height: 842, color: rgb(0.1, 0.1, 0.1) });
      for (let i = 0; i < 10; i++) p.drawCircle({ x: 80 + ((i * 97) % 440), y: 80 + ((i * 211) % 680), size: 4, color: rgb(0.2, 0.2, 0.2) });
    }
    if (s === "big") {
      // ~1.2 MB of incompressible pixels as a raw RGB image XObject
      const w = 640, h = 640, px = new Uint8Array(w * h * 3);
      for (let i = 0; i < px.length; i++) px[i] = (Math.imul(i + 7, 2654435761) >>> 13) & 255;
      const stream = doc.context.stream(px, { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8 });
      const ref = doc.context.register(stream);
      const name = p.node.newXObject("Im", ref);
      p.pushOperators(pushGraphicsState(), concatTransformationMatrix(500, 0, 0, 500, 50, 150), drawObject(name), popGraphicsState());
    }
  }
  if (outline) {
    const ctx = doc.context;
    const pages = doc.getPages();
    const root = ctx.nextRef();
    const build = (items: { title: string; page: number; kids?: { title: string; page: number }[] }[], parent: PDFRef) => {
      const refs = items.map(() => ctx.nextRef());
      items.forEach((it, i) => {
        const d = ctx.obj({ Title: PDFString.of(it.title), Parent: parent, Dest: [pages[it.page].ref, PDFName.of("Fit")] });
        if (i > 0) d.set(PDFName.of("Prev"), refs[i - 1]);
        if (i < items.length - 1) d.set(PDFName.of("Next"), refs[i + 1]);
        if (it.kids?.length) { const k = build(it.kids, refs[i]); d.set(PDFName.of("First"), k[0]); d.set(PDFName.of("Last"), k[k.length - 1]); d.set(PDFName.of("Count"), ctx.obj(k.length)); }
        ctx.assign(refs[i], d);
      });
      return refs;
    };
    const top = build(outline, root);
    ctx.assign(root, ctx.obj({ Type: "Outlines", First: top[0], Last: top[top.length - 1], Count: top.length }));
    doc.catalog.set(PDFName.of("Outlines"), root);
  }
  return doc.save();
}

async function open(page: Page, tool: string, bytes: Uint8Array, locale = "pt-BR") {
  await page.goto(`/${locale}/${tool}`);
  await page.getByTestId("file-input").setInputFiles({ name: "doc.pdf", mimeType: "application/pdf", buffer: Buffer.from(bytes) });
}
async function download(page: Page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Baixar|Download|Descargar/ }).click()]);
  return { name: dl.suggestedFilename(), data: new Uint8Array(fs.readFileSync((await dl.path())!)) };
}
const texts = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPageCount();

test("remove blank pages: scan noise counts as blank, text pages stay, preview before removing", async ({ page }) => {
  await open(page, "remove-blank-pages", await makePdf(["text:Capa", "blank", "text:Meio", "noise", "text:Fim"]));
  await expect(page.getByTestId("clean-summary")).toHaveText("2 páginas em branco serão removidas.");
  await expect(page.locator("[data-removed]")).toHaveCount(2);
  // low sensitivity keeps the dusty scan
  await page.getByText("Baixa: só páginas totalmente brancas").click();
  await expect(page.getByTestId("clean-summary")).toHaveText("1 página em branco será removida.");
  await page.getByText("Média: tolera poeira e bordas de scan").click();
  await page.getByRole("button", { name: "Remover 2 páginas" }).click();
  const out = await download(page);
  expect(out.name).toBe("doc-no-blanks.pdf");
  expect(await texts(out.data)).toBe(3);
});

test("remove duplicate pages: groups by text, choose which to keep", async ({ page }) => {
  const long = "Contrato de prestação de serviços - cláusula primeira";
  await open(page, "remove-duplicate-pages", await makePdf([`text:${long}`, "text:Uma página bem diferente das outras aqui", `text:${long}`, "blank", "blank"]), "en");
  await expect(page.getByTestId("clean-summary")).toHaveText("2 groups of duplicate pages.");
  await expect(page.getByTestId("dup-group").first()).toContainText("Same text");
  await expect(page.getByTestId("dup-group").nth(1)).toContainText("Same image");
  await page.getByRole("button", { name: "Remove 2 pages" }).click();
  expect(await texts((await download(page)).data)).toBe(3);
});

test("split by size: ZIP of parts under the limit, warning for a page alone over it", async ({ page }) => {
  await open(page, "split-pdf-by-size", await makePdf(["text:a", "text:b", "big", "text:c"]));
  await page.locator("#cl-mb").fill("0.5");
  await page.getByRole("button", { name: "Dividir em partes de até 0.5 MB" }).click();
  await expect(page.getByTestId("oversized")).toContainText("A página 3 sozinha passa de 0.5 MB");
  const out = await download(page);
  expect(out.name).toBe("doc-parts.zip");
  expect(unzipNames(out.data)).toEqual(["doc-01.pdf", "doc-02.pdf", "doc-03.pdf"]);
});

test("split by bookmarks: level choice, file names from titles; clear message without bookmarks", async ({ page }) => {
  const pdf = await makePdf(["text:capa", "text:c1", "text:c1.1", "text:c2", "text:c2b"],
    [{ title: "Introdução", page: 1, kids: [{ title: "Detalhe/1", page: 2 }] }, { title: "Conclusão", page: 3 }]);
  await open(page, "split-pdf-by-bookmarks", pdf);
  await expect(page.getByTestId("chapter-list").locator("li")).toHaveCount(3);
  await page.getByText("Nível 2", { exact: true }).click();
  await expect(page.getByTestId("chapter-list").locator("li")).toHaveCount(4);
  await page.getByRole("button", { name: "Dividir em 4 arquivos" }).click();
  const out = await download(page);
  expect(unzipNames(out.data)).toEqual(["00 - doc.pdf", "01 - Introdução.pdf", "02 - Detalhe 1.pdf", "03 - Conclusão.pdf"]);

  await open(page, "split-pdf-by-bookmarks", await makePdf(["text:x", "text:y"]));
  await expect(page.getByTestId("no-bookmarks")).toContainText("Este PDF não tem marcadores");
  await expect(page.getByRole("button", { name: /Dividir em/ })).toHaveCount(0);
});

test("RTL and dark mode render the tool", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page, "remove-blank-pages", await makePdf(["text:a", "blank"]), "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("clean-summary")).toBeVisible();
});
