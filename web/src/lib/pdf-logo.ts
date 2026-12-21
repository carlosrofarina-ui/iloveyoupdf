import { clip, degrees, endPath, PDFArray, popGraphicsState, pushGraphicsState, rectangle, rgb, PDFDict, PDFDocument, PDFName, type PDFPage, type PDFImage } from "pdf-lib";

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

type Box = ReturnType<PDFPage["getCropBox"]>;

// Map visual coordinates (origin at the displayed lower left) back to PDF user space.
function point(box: Box, angle: number, u: number, v: number) {
  const { x, y, width, height } = box;
  switch (angle) {
    case 90: return { x: x + width - v, y: y + u };
    case 180: return { x: x + width - u, y: y + height - v };
    case 270: return { x: x + v, y: y + height - u };
    default: return { x: x + u, y: y + v };
  }
}

function expand(box: Box, angle: number, amount: number): Box {
  return {
    x: box.x - (angle === 270 ? amount : 0),
    y: box.y - (angle === 0 ? amount : 0),
    width: box.width + (angle % 180 ? amount : 0),
    height: box.height + (angle % 180 ? 0 : amount),
  };
}

// Annotations paint independently of the page content clip. Do not expose hidden ones.
function safeAnnotations(page: PDFPage, box: Box) {
  return (page.node.Annots()?.asArray() ?? []).every(ref => {
    const annot = page.doc.context.lookup(ref, PDFDict);
    const rect = annot.lookupMaybe(PDFName.of("Rect"), PDFArray)?.asRectangle();
    return rect && rect.width >= 0 && rect.height >= 0 && rect.x >= box.x && rect.y >= box.y &&
      rect.x + rect.width <= box.x + box.width && rect.y + rect.height <= box.y + box.height;
  });
}

function clipOriginal(page: PDFPage, box: Box) {
  const ctx = page.doc.context;
  const contents = page.node.Contents();
  // A shared Contents array must not transmit the clip or the logo to another page.
  if (contents instanceof PDFArray) page.node.set(PDFName.Contents, contents.clone());
  page.node.normalize();
  if (!contents) return;
  const start = ctx.contentStream([
    pushGraphicsState(), rectangle(box.x, box.y, box.width, box.height), clip(), endPath(),
  ]);
  page.node.wrapContentStreams(ctx.register(start), ctx.register(ctx.contentStream([popGraphicsState()])));
}

/** Only fresh exports. Scanner pages already have space reserved before OCR. */
export async function brandExport(bytes: Uint8Array, png: Uint8Array, reserved = false) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (doc.context.enumerateIndirectObjects().some(([, obj]) =>
    obj instanceof PDFDict && (obj.has(PDFName.of("ByteRange")) || obj.get(PDFName.of("FT")) === PDFName.of("Sig"))
  )) return bytes;
  let logo: PDFImage | undefined;
  for (const page of doc.getPages()) {
    if (page.node.has(mark)) continue;
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    if (angle % 90) continue;
    const media = page.getMediaBox(), crop = page.getCropBox();
    const x = Math.max(media.x, crop.x), y = Math.max(media.y, crop.y);
    const visible = {
      x, y,
      width: Math.min(media.x + media.width, crop.x + crop.width) - x,
      height: Math.min(media.y + media.height, crop.y + crop.height) - y,
    };
    if (visible.width <= 0 || visible.height <= 0) continue;
    const w = angle % 180 ? visible.height : visible.width;
    const h = angle % 180 ? visible.width : visible.height;
    // Only an unchanged scanner/DANFE sheet can rely on its preallocated band.
    const hasBand = reserved && !angle && w === media.width && h === media.height;
    const extra = hasBand ? 0 : footerHeight(w, h);
    const sheet = expand(media, angle, extra);
    if (Math.max(sheet.width, sheet.height) > 14400 || (extra && !safeAnnotations(page, visible))) continue;
    if (extra) {
      clipOriginal(page, visible);
      const view = expand(visible, angle, extra);
      page.setMediaBox(sheet.x, sheet.y, sheet.width, sheet.height);
      page.setCropBox(view.x, view.y, view.width, view.height);
      // Give the new band a paper background. Some renderers round a clip outwards by a pixel.
      page.drawRectangle({ ...point(visible, angle, 0, -extra), width: w, height: extra, rotate: degrees(angle), color: rgb(1, 1, 1) });
    }
    logo ??= await doc.embedPng(png);
    const box = watermarkLayout(w, h);
    page.drawImage(logo, {
      ...point(visible, angle, box.x, box.y - extra),
      width: box.width, height: box.height, rotate: degrees(angle),
    });
    page.node.set(mark, PDFName.of("Full"));
  }
  return logo ? doc.save() : bytes;
}
