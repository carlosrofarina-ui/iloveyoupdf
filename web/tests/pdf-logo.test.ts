import { readFileSync } from "node:fs";
import { PDFDocument, PDFName } from "pdf-lib";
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
  doc.addPage();
  doc.catalog.set(PDFName.of("TestSignature"), doc.context.register(doc.context.obj({ Type: "Sig", ByteRange: [0, 3, 6, 10] })));
  const input = await doc.save();
  expect(await brandExport(input, logo)).toBe(input);
});
