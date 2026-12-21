import { PDFDocument } from "pdf-lib";
import { brandExport, drawWatermark, footerHeight } from "../pdf-logo";

export const WATERMARK_TEXT = "iloveyoupdf.org";
export type PageSize = "a4" | "letter" | "fit";
export const PAGE_SIZES: PageSize[] = ["a4", "letter", "fit"];
const SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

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
export async function buildIdPdf(pairs: [ScanPage, ScanPage | undefined][], logoPng: Uint8Array, watermark = true): Promise<Uint8Array> {
  const { idLayout } = await import("./modes");
  const doc = await PDFDocument.create();
  doc.setProducer(WATERMARK_TEXT);
  doc.setCreator(WATERMARK_TEXT);
  const logo = watermark ? await doc.embedPng(logoPng) : undefined;
  for (const [front, back] of pairs) {
    const [pw, ph] = SIZES.a4;
    const page = doc.addPage([pw, ph]);
    const l = idLayout(pw, ph, front.width / front.height);
    page.drawImage(await doc.embedJpg(front.jpeg), l.front);
    if (back) {
      const lb = idLayout(pw, ph, back.width / back.height);
      page.drawImage(await doc.embedJpg(back.jpeg), lb.back);
    }
    if (logo) drawWatermark(page, logo);
  }
  return doc.save();
}

/** Builds one PDF with the given pages, all watermarked. */
export async function buildPdf(pages: ScanPage[], size: PageSize, logoPng: Uint8Array, watermark = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer(WATERMARK_TEXT);
  doc.setCreator(WATERMARK_TEXT);
  const logo = watermark ? await doc.embedPng(logoPng) : undefined;
  for (const p of pages) {
    const img = await doc.embedJpg(p.jpeg);
    const [pw, ph] = pageSizeFor(size, p.width, p.height);
    const page = doc.addPage([pw, ph]);
    const pad = size === "fit" ? 0 : 18;
    const footer = footerHeight(pw, ph);
    const k = Math.min((pw - 2 * pad) / p.width, (ph - footer - pad) / p.height);
    const w = p.width * k, h = p.height * k;
    page.drawImage(img, { x: (pw - w) / 2, y: footer + (ph - footer - pad - h) / 2, width: w, height: h });
    if (logo) drawWatermark(page, logo);
  }
  return doc.save();
}

/** The OCR input already contains the blank footer. */
export function watermarkPdf(bytes: Uint8Array, png: Uint8Array) {
  return brandExport(bytes, png, true);
}
