import { readFileSync } from "node:fs";
import { degrees, PDFDocument, PDFName, rgb } from "pdf-lib";
import { expect, it } from "vitest";
import { brandExport, footerHeight, watermarkLayout } from "@/lib/pdf-logo";
import { brandConversion } from "@/lib/pdf-logo-server";

const logo = readFileSync("public/pdf-logo.png");

it("ships the same transparent PNG to both platforms", () => {
  expect(logo.equals(readFileSync("../android/pdf-core/src/main/resources/ilyp-logo.png"))).toBe(true);
  expect(logo.readUInt32BE(16)).toBe(2100);
  expect(logo.readUInt32BE(20)).toBe(396);
  expect(logo[25]).toBe(6); // RGBA
});

it("keeps the full drawing scale and adds one footer below each original sheet", async () => {
  const doc = await PDFDocument.create();
  for (const size of [[600, 800], [800, 600]] as [number, number][]) doc.addPage(size).drawText("Content", { y: 0 });
  const input = await doc.save();
  const copy = input.slice();
  const out = await brandConversion(input);
  expect(input).toEqual(copy);
  const pages = (await PDFDocument.load(out)).getPages();
  expect(pages).toHaveLength(2);
  pages.forEach((page, i) => {
    const { width, height } = doc.getPage(i).getSize();
    const box = watermarkLayout(width, height);
    expect(page.getCropBox().y).toBeCloseTo(-footerHeight(width, height));
    expect(page.getCropBox().y + box.y + box.height).toBeLessThan(0);
    expect(page.node.has(PDFName.of("ILYPLogo"))).toBe(true);
  });
  expect(await brandConversion(out)).toBe(out);
});

it("passes a signed document through byte for byte", async () => {
  const doc = await PDFDocument.create();
  const signed = doc.addPage();
  signed.setRotation(degrees(270));
  signed.setCropBox(10, 10, 300, 400);
  doc.catalog.set(PDFName.of("TestSignature"), doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 3, 6, 10] })));
  const input = await doc.save();
  expect(await brandExport(input, logo)).toBe(input);
});

it.each([0, 90, 180, 270])("extends the visual bottom at %i degrees and clips the old page", async angle => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  page.setMediaBox(-40, 20, 700, 900);
  page.setCropBox(10, 70, 600, 800);
  page.setTrimBox(20, 80, 580, 780);
  page.setRotation(degrees(angle));
  page.drawRectangle({ x: -40, y: 20, width: 700, height: 900, color: rgb(1, 0, 0) });
  page.drawRectangle({ x: 10, y: 70, width: 600, height: 800, color: rgb(1, 1, 1) });
  const bytes = await brandExport(await doc.save(), logo);
  const result = (await PDFDocument.load(bytes)).getPage(0);
  const w = angle % 180 ? 800 : 600, h = angle % 180 ? 600 : 800;
  const f = footerHeight(w, h);
  expect(result.getRotation().angle).toBe(angle);
  expect(result.getTrimBox()).toEqual(page.getTrimBox());
  for (const [old, box] of [[page.getMediaBox(), result.getMediaBox()], [page.getCropBox(), result.getCropBox()]]) {
    expect(box.x).toBeCloseTo(old.x - (angle === 270 ? f : 0));
    expect(box.y).toBeCloseTo(old.y - (angle === 0 ? f : 0));
    expect(box.width).toBeCloseTo(old.width + (angle % 180 ? f : 0));
    expect(box.height).toBeCloseTo(old.height + (angle % 180 ? 0 : f));
  }
  const { getDocument, OPS, Util } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loading = getDocument({ data: bytes });
  const pdf = await loading.promise;
  try {
    const rendered = await pdf.getPage(1);
    const viewport = rendered.getViewport({ scale: 1 });
    const ops = await rendered.getOperatorList();
    expect(ops.fnArray.indexOf(OPS.clip)).toBeGreaterThanOrEqual(0);
    const image = ops.fnArray.indexOf(OPS.paintImageXObject);
    expect(image).toBeGreaterThan(ops.fnArray.indexOf(OPS.clip));
    let matrix = viewport.transform;
    const stack: number[][] = [];
    for (let i = 0; i < image; i++) {
      if (ops.fnArray[i] === OPS.save) stack.push(matrix);
      if (ops.fnArray[i] === OPS.restore) matrix = stack.pop()!;
      if (ops.fnArray[i] === OPS.transform) matrix = Util.transform(matrix, ops.argsArray[i]);
    }
    const expected = watermarkLayout(w, h);
    [expected.width, 0, 0, -expected.height, expected.x, h + f - expected.y]
      .forEach((value, i) => expect(matrix[i]).toBeCloseTo(value, 4));
  } finally {
    await loading.destroy();
  }
});

it("leaves a hidden annotation outside the original crop inaccessible", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  page.setCropBox(0, 100, 600, 700);
  page.node.addAnnot(doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 60, 50, 90] })));
  const input = await doc.save();
  expect(await brandExport(input, logo)).toBe(input);
});
