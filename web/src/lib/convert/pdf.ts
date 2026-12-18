import { PDFDocument } from "pdf-lib";

export interface PageImage { data: Uint8Array; type: "png" | "jpg"; width: number; height: number }

/** PDF pages can't exceed 200 in (14 400 pt). */
const MAX_PT = 14400;

/** One page per image, the page the size of the image (1 px = 1 pt), like Stirling's "fit document to image". */
export async function imagesToPdf(images: PageImage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setProducer("iloveyoupdf");
  doc.setCreator("iloveyoupdf");
  for (const img of images) {
    const embedded = img.type === "png" ? await doc.embedPng(img.data) : await doc.embedJpg(img.data);
    const k = Math.min(1, MAX_PT / Math.max(img.width, img.height));
    const w = Math.round(img.width * k * 100) / 100, h = Math.round(img.height * k * 100) / 100;
    doc.addPage([w, h]).drawImage(embedded, { x: 0, y: 0, width: w, height: h });
  }
  return doc.save();
}
