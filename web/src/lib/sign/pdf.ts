import { PDFDocument, PDFName, PDFNumber, PDFArray, degrees, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject, type PDFPage } from "pdf-lib";
import { normRotation, placementMatrix, type PageGeom, type Placement } from "./geometry";

export interface Stamp extends Placement {
  page: number;
  /** PNG or JPEG bytes */
  bytes: Uint8Array;
  mime: "image/png" | "image/jpeg";
}

/** Geometry of a pdf-lib page: CropBox (what viewers show) and /Rotate. */
export function pageGeom(page: PDFPage): PageGeom {
  const box = page.getCropBox();
  return { x0: box.x, y0: box.y, width: box.width, height: box.height, rotate: normRotation(page.getRotation().angle) };
}

/** Paint every stamp on its page with an exact `cm` matrix and return the new PDF. */
export async function stampPdf(input: Uint8Array | ArrayBuffer, stamps: Stamp[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  const pages = doc.getPages();
  const cache = new Map<Uint8Array, Awaited<ReturnType<typeof doc.embedPng>>>();
  for (const s of stamps) {
    const page = pages[s.page];
    if (!page) continue;
    let img = cache.get(s.bytes);
    if (!img) {
      img = s.mime === "image/png" ? await doc.embedPng(s.bytes) : await doc.embedJpg(s.bytes);
      cache.set(s.bytes, img);
    }
    const name = page.node.newXObject("Sig", img.ref);
    const m = placementMatrix(pageGeom(page), s);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m), drawObject(name), popGraphicsState());
  }
  return doc.save();
}

/** A JPG/PNG becomes a one-page PDF the size of the image (96 dpi → points). */
export async function imageToPdf(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const img = mime === "image/png" ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const k = 0.75, w = img.width * k, h = img.height * k;
  const page = doc.addPage([w, h]);
  page.drawImage(img, { x: 0, y: 0, width: w, height: h });
  return doc.save();
}

/** Test helper: a blank PDF page of the given size and rotation, optionally with an offset MediaBox. */
export async function blankPdf(pagesSpec: { width: number; height: number; rotate?: number; x0?: number; y0?: number }[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const p of pagesSpec) {
    const page = doc.addPage([p.width, p.height]);
    if (p.x0 || p.y0) page.node.set(PDFName.of("MediaBox"), PDFArray.withContext(doc.context));
    if (p.x0 || p.y0) {
      const arr = page.node.get(PDFName.of("MediaBox")) as PDFArray;
      for (const n of [p.x0 ?? 0, p.y0 ?? 0, (p.x0 ?? 0) + p.width, (p.y0 ?? 0) + p.height]) arr.push(PDFNumber.of(n));
    }
    if (p.rotate) page.setRotation(degrees(p.rotate));
  }
  return doc.save();
}
