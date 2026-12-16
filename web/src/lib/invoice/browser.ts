/**
 * Browser side of the invoice reader: text layer (pdf.js), barcode/QR reading (the browser's
 * BarcodeDetector, when it exists) and optional OCR through our Stirling proxy. Nothing is stored.
 */
import { loadPdfjs, imageBytesForPdf } from "@/lib/sign/browser";
import type { Evidence } from "./model";

type Detected = { rawValue: string; format: string };
interface Detector { detect(src: CanvasImageSource | ImageBitmap): Promise<Detected[]> }
type DetectorCtor = { new (o?: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

const WANTED = ["itf", "qr_code", "code_128", "pdf417", "data_matrix"];
let detector: Promise<Detector | null> | null = null;

/** The browser's barcode reader limited to the formats boletos and DANFEs use; null if unsupported. */
export function barcodeDetector(): Promise<Detector | null> {
  detector ??= (async () => {
    const Ctor = (globalThis as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor) return null;
    try {
      const formats = (await Ctor.getSupportedFormats()).filter((f) => WANTED.includes(f));
      return formats.length ? new Ctor({ formats }) : null;
    } catch {
      return null;
    }
  })();
  return detector;
}

export const toCodes = (found: Detected[]): Evidence["codes"] =>
  found.map((d) => ({ raw: d.rawValue, format: d.format, source: d.format === "qr_code" ? "qr" : "barcode" }));

async function detectIn(src: CanvasImageSource | ImageBitmap): Promise<Evidence["codes"]> {
  const d = await barcodeDetector();
  if (!d) return [];
  try { return toCodes(await d.detect(src)); } catch { return []; }
}

/** Text items grouped into lines by their baseline, top to bottom, left to right. */
export function linesOf(items: { str: string; x: number; y: number }[]): string {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
  for (const it of sorted) {
    const l = lines.find((x) => Math.abs(x.y - it.y) < 3);
    if (l) l.parts.push({ x: it.x, s: it.str });
    else lines.push({ y: it.y, parts: [{ x: it.x, s: it.str }] });
  }
  return lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ")).join("\n");
}

const MAX_PAGES = 20;
const SCAN_PAGES = 3;

/** PDF: text layer of every page + barcodes on the first pages rendered at 2×. */
export async function readPdf(bytes: Uint8Array): Promise<Evidence> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const codes: Evidence["codes"] = [];
  const texts: string[] = [];
  const canScan = !!(await barcodeDetector());
  try {
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: { str: string; x: number; y: number }[] = [];
      for (const it of content.items) {
        if (!("str" in it) || !it.str.trim()) continue;
        const t = it.transform as number[];
        items.push({ str: it.str, x: t[4], y: vp.height - t[5] });
      }
      texts.push(linesOf(items));
      if (canScan && n <= SCAN_PAGES) {
        const v2 = page.getViewport({ scale: 2 });
        const c = document.createElement("canvas");
        c.width = Math.ceil(v2.width); c.height = Math.ceil(v2.height);
        await page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: v2 }).promise;
        codes.push(...(await detectIn(c)));
      }
      page.cleanup();
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  return { codes, text: texts.join("\n"), textSource: "text" };
}

export async function readImage(file: Blob): Promise<Evidence> {
  try {
    const bmp = await createImageBitmap(file);
    const codes = await detectIn(bmp);
    bmp.close();
    return { codes };
  } catch {
    return { codes: [] };
  }
}

/** OCR through Stirling (only when the user asks): image → one-page PDF → OCR'd PDF → text. */
export async function ocrText(file: File): Promise<string> {
  let pdf: Blob = file;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    const { PDFDocument } = await import("pdf-lib");
    const img = await imageBytesForPdf(file);
    const doc = await PDFDocument.create();
    const emb = img.mime === "image/png" ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
    doc.addPage([emb.width, emb.height]).drawImage(emb, { x: 0, y: 0, width: emb.width, height: emb.height });
    pdf = new Blob([new Uint8Array(await doc.save())], { type: "application/pdf" });
  }
  const form = new FormData();
  form.append("fileInput", pdf, file.name.replace(/\.[^.]+$/, "") + ".pdf");
  form.append("languages", "por");
  const r = await fetch("/api/tools/ocr-pdf", { method: "POST", body: form });
  if (!r.ok) throw new Error(`ocr ${r.status}`);
  const ev = await readPdf(new Uint8Array(await r.arrayBuffer()));
  return ev.text ?? "";
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
