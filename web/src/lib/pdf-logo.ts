import { PDFDict, PDFDocument, PDFName, type PDFPage, type PDFImage } from "pdf-lib";

export function watermarkLayout(w: number, h: number) {
  const margin = Math.min(w, h) * 0.03;
  const aspect = 2100 / 396;
  const height = Math.min(h * 0.03, w * 0.30 / aspect, 30);
  const width = height * aspect;
  return { x: w - margin - width, y: margin, width, height };
}

export function footerHeight(w: number, h: number) {
  const logo = watermarkLayout(w, h);
  return logo.y * 1.5 + logo.height;
}

const mark = PDFName.of("ILYPLogo");
export function drawWatermark(page: PDFPage, logo: PDFImage) {
  if (page.node.has(mark)) return;
  page.drawImage(logo, watermarkLayout(page.getWidth(), page.getHeight()));
  page.node.set(mark, PDFName.of("Full"));
}

export async function loadLogo() {
  const response = await fetch("/pdf-logo.png");
  if (!response.ok) throw new Error("PDF logo unavailable");
  return new Uint8Array(await response.arrayBuffer());
}

/** Only fresh exports. Scanner pages already have space reserved before OCR. */
export async function brandExport(bytes: Uint8Array, png: Uint8Array, reserved = false) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.context.enumerateIndirectObjects().some(([, obj]) =>
    obj instanceof PDFDict && (obj.has(PDFName.of("ByteRange")) || obj.get(PDFName.of("FT")) === PDFName.of("Sig"))
  )) return bytes;
  const pages = doc.getPages().filter(p => !p.node.has(mark));
  if (!pages.length) return bytes;
  const logo = await doc.embedPng(png);
  for (const page of pages) {
    const { width, height } = page.getSize();
    const crop = page.getCropBox();
    if (page.getRotation().angle || crop.x || crop.y || crop.width !== width || crop.height !== height) continue;
    if (!reserved) {
      // Keep link rectangles aligned by extending the sheet below its original origin.
      const footer = footerHeight(width, height);
      if (height + footer > 14400) continue;
      page.setMediaBox(0, -footer, width, height + footer);
      page.setCropBox(0, -footer, width, height + footer);
      const box = watermarkLayout(width, height);
      page.drawImage(logo, { ...box, y: box.y - footer });
      page.node.set(mark, PDFName.of("Full"));
    } else drawWatermark(page, logo);
  }
  return doc.save();
}
