"use client";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageGeom } from "./geometry";
import { normRotation } from "./geometry";

/** A reusable image (signature, text, date): a PNG data URL and its pixel size. */
export interface Asset { id: string; url: string; w: number; h: number; kind: "sig" | "text" }

let pdfjs: Promise<typeof import("pdfjs-dist")> | null = null;
/** pdf.js is only downloaded when a document is opened. */
export function loadPdfjs() {
  pdfjs ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  });
  return pdfjs;
}

export async function openPdf(bytes: Uint8Array): Promise<{ doc: PDFDocumentProxy; geoms: PageGeom[] }> {
  const m = await loadPdfjs();
  const doc = await m.getDocument({ data: bytes.slice() }).promise;
  const geoms: PageGeom[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const [x0, y0, x1, y1] = p.view;
    geoms.push({ x0, y0, width: x1 - x0, height: y1 - y0, rotate: normRotation(p.rotate) });
  }
  return { doc, geoms };
}

const uid = () => Math.random().toString(36).slice(2, 10);

/** Crop a canvas to its non-transparent pixels (plus a small margin). */
export function trimCanvas(c: HTMLCanvasElement, pad = 6): HTMLCanvasElement | null {
  const ctx = c.getContext("2d")!;
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[(y * width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d")!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

export const canvasAsset = (c: HTMLCanvasElement, kind: Asset["kind"] = "sig"): Asset =>
  ({ id: uid(), url: c.toDataURL("image/png"), w: c.width, h: c.height, kind });

/** Render a line of text as a transparent PNG. */
export async function textAsset(text: string, family: string, color: string, weight = 400, kind: Asset["kind"] = "sig"): Promise<Asset> {
  const px = 96;
  const font = `${weight} ${px}px ${family}`;
  try { await document.fonts.load(font, text); } catch { /* fall back to whatever is available */ }
  const c = document.createElement("canvas");
  let ctx = c.getContext("2d")!;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + px;
  c.width = w; c.height = Math.ceil(px * 1.8);
  ctx = c.getContext("2d")!;
  ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = "middle";
  ctx.fillText(text, px / 2, c.height / 2);
  return canvasAsset(trimCanvas(c, 8) ?? c, kind);
}

export async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Uploaded signature image → PNG asset; optionally turns near-white pixels transparent. */
export async function imageAsset(file: Blob, removeWhite: boolean): Promise<Asset> {
  const img = await loadImage(file);
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if (removeWhite) {
    const d = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      const lum = Math.min(d.data[i], d.data[i + 1], d.data[i + 2]);
      if (lum > 225) d.data[i + 3] = 0;
      else if (lum > 180) d.data[i + 3] = Math.round(d.data[i + 3] * (225 - lum) / 45);
    }
    ctx.putImageData(d, 0, 0);
    return canvasAsset(trimCanvas(c, 4) ?? c);
  }
  return canvasAsset(c);
}

/** Any image the browser can decode → PNG or JPEG bytes pdf-lib can embed. */
export async function imageBytesForPdf(file: File): Promise<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" }> {
  if (file.type === "image/png" || file.type === "image/jpeg")
    return { bytes: new Uint8Array(await file.arrayBuffer()), mime: file.type };
  const img = await loadImage(file);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const blob = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/png"));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: "image/png" };
}

export const dataUrlBytes = (url: string) => Uint8Array.from(atob(url.split(",")[1]), (ch) => ch.charCodeAt(0));

const KEY = "ilyp.signatures";
export function loadSaved(): Asset[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as Asset[]).filter((a) => a?.url?.startsWith("data:image/png")); } catch { return []; }
}
export function storeSaved(list: Asset[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 6))); } catch { /* storage full or disabled */ }
}
