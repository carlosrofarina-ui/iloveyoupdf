"use client";
import { brandExport, loadLogo } from "@/lib/pdf-logo";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfjs } from "@/lib/sign/browser";
import { zip } from "@/lib/scan/zip";
import { CONVERT, MIME, outName } from "./spec";
import { encodePng } from "./png";
import { imagesToPdf, type PageImage } from "./pdf";
import { decodeTiff, type Raster } from "./tiff";
import { decodeHeic } from "./heic";
import { pageSvg, type TextRun } from "./svg";

export interface Output { name: string; blob: Blob }
export interface Progress { done: number; total: number; stage?: "heic" }

/** Biggest canvas we draw (browsers refuse ~16k sides / ~268 MP; phones much less). */
const MAX_SIDE = 12000, MAX_PIXELS = 60_000_000;
export const fitScale = (w: number, h: number, want: number) => Math.min(want, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h)));

const bytes = async (f: Blob) => new Uint8Array(await f.arrayBuffer());

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), type, quality));

function rasterCanvas(r: Raster, background?: string): HTMLCanvasElement {
  const c = canvas(r.width, r.height);
  const ctx = c.getContext("2d")!;
  const img = new ImageData(new Uint8ClampedArray(r.rgba.buffer as ArrayBuffer, r.rgba.byteOffset, r.rgba.byteLength), r.width, r.height);
  if (!background) { ctx.putImageData(img, 0, 0); return c; }
  // JPEG has no alpha: compose over white instead of black
  const tmp = canvas(r.width, r.height);
  tmp.getContext("2d")!.putImageData(img, 0, 0);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, r.width, r.height);
  ctx.drawImage(tmp, 0, 0);
  return c;
}

/** The browser's own decoder (WebP everywhere; HEIC in Safari) → RGBA. */
async function nativeRaster(file: Blob): Promise<Raster> {
  const bmp = await createImageBitmap(file);
  const c = canvas(bmp.width, bmp.height);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return { width: c.width, height: c.height, rgba: new Uint8Array(ctx.getImageData(0, 0, c.width, c.height).data.buffer) };
}

async function heicRasters(file: File): Promise<Raster[]> {
  try {
    return await decodeHeic(await bytes(file));
  } catch (e) {
    // Safari decodes HEIC natively: last resort when the WASM decoder can't (or can't load)
    try { return [await nativeRaster(file)]; } catch { throw e; }
  }
}

async function rastersOf(file: File, from: "heic" | "webp" | "tiff"): Promise<Raster[]> {
  if (from === "tiff") return decodeTiff(await bytes(file));
  if (from === "webp") return [await nativeRaster(file)];
  return heicRasters(file);
}

/** Pages of a PDF, opened once (also used to show the page count). */
export async function openPdf(file: File): Promise<PDFDocumentProxy> {
  const m = await loadPdfjs();
  return m.getDocument({ data: await bytes(file) }).promise;
}

async function renderPage(doc: PDFDocumentProxy, n: number, dpi: number) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: fitScale(base.width, base.height, dpi / 72) });
  const c = canvas(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvas: c, canvasContext: ctx, viewport }).promise;
  return { page, base, canvas: c };
}

const dataUrl = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result as string);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});

/**
 * Runs one of the CONVERT tools on the given files, all in the browser.
 * Returns one output per image/page, or a single PDF for the "→ PDF" tools.
 */
export async function convert(
  toolId: string, files: File[], opts: { quality?: number; dpi?: number; pages?: number[]; doc?: PDFDocumentProxy },
  onProgress: (p: Progress) => void,
): Promise<{ outputs: Output[]; failed: string[] }> {
  const spec = CONVERT[toolId];
  const outputs: Output[] = [];
  const failed: string[] = [];

  if (spec.from === "pdf") {
    const doc = opts.doc ?? await openPdf(files[0]);
    const pages = opts.pages ?? Array.from({ length: doc.numPages }, (_, i) => i + 1);
    for (const [i, n] of pages.entries()) {
      onProgress({ done: i, total: pages.length });
      if (spec.to === "png") {
        const { canvas: c } = await renderPage(doc, n, opts.dpi ?? 150);
        outputs.push({ name: outName(files[0].name, "png", n), blob: await toBlob(c, "image/png") });
      } else {
        const { page, base, canvas: c } = await renderPage(doc, n, 144);
        const content = await page.getTextContent();
        const m = await loadPdfjs();
        const H = base.height;
        const texts: TextRun[] = content.items.filter((it) => "str" in it).map((it) => {
          const t = m.Util.transform(base.transform, it.transform) as number[];
          // back to a y-up matrix with upright glyphs (pageSvg flips it again)
          return { str: it.str, width: it.width, transform: [t[0], -t[1], t[2], -t[3], t[4], H - t[5]] };
        });
        const svg = pageSvg({ width: base.width, height: H, image: await dataUrl(await toBlob(c, "image/png")), texts });
        outputs.push({ name: outName(files[0].name, "svg", n), blob: new Blob([svg], { type: MIME.svg }) });
      }
    }
    onProgress({ done: pages.length, total: pages.length });
    return { outputs, failed };
  }

  const from = spec.from;
  const pdfPages: PageImage[] = [];
  for (const [i, f] of files.entries()) {
    onProgress({ done: i, total: files.length, stage: from === "heic" ? "heic" : undefined });
    try {
      const rasters = await rastersOf(f, from);
      for (const [j, r] of rasters.entries()) {
        const page = rasters.length > 1 ? j + 1 : undefined;
        if (spec.to === "pdf") pdfPages.push({ data: await encodePng(r.rgba, r.width, r.height), type: "png", width: r.width, height: r.height });
        else if (spec.to === "jpg") outputs.push({ name: outName(f.name, "jpg", page), blob: await toBlob(rasterCanvas(r, "#fff"), "image/jpeg", opts.quality ?? 0.8) });
        else outputs.push({ name: outName(f.name, "png", page), blob: new Blob([await encodePng(r.rgba, r.width, r.height) as BlobPart], { type: MIME.png }) });
      }
    } catch {
      failed.push(f.name);
    }
  }
  onProgress({ done: files.length, total: files.length });
  if (spec.to === "pdf" && pdfPages.length) {
    const name = files.length === 1 ? outName(files[0].name, "pdf") : `iloveyoupdf-${toolId.replace(/-to-pdf$/, "")}.pdf`;
    outputs.push({ name, blob: new Blob([await brandExport(await imagesToPdf(pdfPages), await loadLogo()) as BlobPart], { type: MIME.pdf }) });
  }
  return { outputs, failed };
}

/** All outputs in one store-only ZIP. */
export async function zipAll(outputs: Output[], name: string): Promise<Output> {
  const files = await Promise.all(outputs.map(async (o) => ({ name: o.name, data: await bytes(o.blob) })));
  return { name, blob: new Blob([zip(files) as BlobPart], { type: "application/zip" }) };
}
