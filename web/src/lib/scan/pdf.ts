import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";

export const WATERMARK_TEXT = "iloveyoupdf.org";
export type PageSize = "a4" | "letter" | "fit";
export const PAGE_SIZES: PageSize[] = ["a4", "letter", "fit"];
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

/** Watermark box: height ≈ 3% of the page height, bottom-right, with a safety margin. */
export const WM = { heightRatio: 0.03, opacity: 0.6, marginRatio: 0.025, minMargin: 10 };

export interface WatermarkLayout {
  x: number; y: number; width: number; height: number;
  symbol: { x: number; y: number; width: number; height: number };
  text: { x: number; y: number; size: number; width: number };
}

/**
 * Lays out [symbol][gap][text] so its right/bottom edges sit `margin` away from the page corner.
 * `textWidthAt(size)` measures the text at a font size; `symbolAspect` = width / height.
 */
export function watermarkLayout(pageW: number, pageH: number, textWidthAt: (size: number) => number, symbolAspect: number): WatermarkLayout {
  const height = pageH * WM.heightRatio;
  const margin = Math.max(WM.minMargin, Math.min(pageW, pageH) * WM.marginRatio);
  const symH = height, symW = symH * symbolAspect;
  const size = height * 0.62;
  const gap = height * 0.25;
  const tw = textWidthAt(size);
  const width = symW + gap + tw;
  const x = pageW - margin - width, y = margin;
  return {
    x, y, width, height,
    symbol: { x, y, width: symW, height: symH },
    text: { x: x + symW + gap, y: y + (height - size * 0.72) / 2, size, width: tw },
  };
}

export function drawWatermark(page: PDFPage, font: PDFFont, symbol: PDFImage) {
  const { width, height } = page.getSize();
  const l = watermarkLayout(width, height, (s) => font.widthOfTextAtSize(WATERMARK_TEXT, s), symbol.width / symbol.height);
  page.drawImage(symbol, { ...l.symbol, opacity: WM.opacity });
  page.drawText(WATERMARK_TEXT, { x: l.text.x, y: l.text.y, size: l.text.size, font, color: rgb(0.106, 0.145, 0.224), opacity: WM.opacity });
}

/** Page size in points for an image (px) — A4/Letter follow the image orientation; "fit" keeps the image ratio. */
export function pageSizeFor(size: PageSize, imgW: number, imgH: number): [number, number] {
  const landscape = imgW > imgH;
  if (size === "fit") {
    const k = 841.89 / Math.max(imgW, imgH);
    return [imgW * k, imgH * k];
  }
  const [a, b] = SIZES[size];
  return landscape ? [b, a] : [a, b];
}

export interface ScanPage { jpeg: Uint8Array; width: number; height: number }

/** Front/back pairs of an ID card: one A4 page per pair, each side at real ID-1 size. */
export async function buildIdPdf(pairs: [ScanPage, ScanPage | undefined][], symbolPng: Uint8Array, watermark = true): Promise<Uint8Array> {
  const { idLayout } = await import("./modes");
  const doc = await PDFDocument.create();
  doc.setProducer(WATERMARK_TEXT);
  doc.setCreator(WATERMARK_TEXT);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const symbol = await doc.embedPng(symbolPng);
  for (const [front, back] of pairs) {
    const [pw, ph] = SIZES.a4;
    const page = doc.addPage([pw, ph]);
    const l = idLayout(pw, ph, front.width / front.height);
    page.drawImage(await doc.embedJpg(front.jpeg), l.front);
    if (back) {
      const lb = idLayout(pw, ph, back.width / back.height);
      page.drawImage(await doc.embedJpg(back.jpeg), lb.back);
    }
    if (watermark) drawWatermark(page, font, symbol);
  }
  return doc.save();
}

/** Builds one PDF with the given pages, all watermarked. */
export async function buildPdf(pages: ScanPage[], size: PageSize, symbolPng: Uint8Array, watermark = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer(WATERMARK_TEXT);
  doc.setCreator(WATERMARK_TEXT);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const symbol = await doc.embedPng(symbolPng);
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const [pw, ph] = pageSizeFor(size, p.width, p.height);
    const page = doc.addPage([pw, ph]);
    const pad = size === "fit" ? 0 : 18;
    const k = Math.min((pw - 2 * pad) / p.width, (ph - 2 * pad) / p.height);
    const w = p.width * k, h = p.height * k;
    page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
    if (watermark) drawWatermark(page, font, symbol);
  }
  return doc.save();
}

/** Watermarks every page of an existing PDF (used after OCR, which skips pages that already have text). */
export async function watermarkPdf(bytes: Uint8Array, symbolPng: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  doc.setCreator(WATERMARK_TEXT);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const symbol = await doc.embedPng(symbolPng);
  for (const page of doc.getPages()) drawWatermark(page, font, symbol);
  return doc.save();
}
