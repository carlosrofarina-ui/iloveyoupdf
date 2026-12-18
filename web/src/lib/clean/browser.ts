/** Browser side of the clean/split tools: pdf.js reads and renders, pdf-lib writes. Nothing is uploaded. */
import { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { inkRatio } from "./blank";
import { dHash } from "./dupes";
import { planBySize } from "./size";
import type { OutlineNode, Range } from "./bookmarks";
import { zip } from "@/lib/scan/zip";

export interface PageInfo { thumb: string; ink: number; text: string; textChars: number; hash: bigint }

/** Renders each page small (thumbnail + ink share + 9×8 hash) and reads its text layer. */
export async function analyzePages(doc: PDFDocumentProxy, onProgress: (done: number) => void): Promise<PageInfo[]> {
  const out: PageInfo[] = [];
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const tiny = document.createElement("canvas");
  tiny.width = 9; tiny.height = 8;
  const tctx = tiny.getContext("2d", { willReadFrequently: true })!;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 240 / Math.max(vp1.width, vp1.height) });
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    const tc = await page.getTextContent();
    const text = tc.items.map((it) => ("str" in it ? it.str : "")).join(" ");
    page.cleanup();
    const ink = inkRatio(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    tctx.drawImage(c, 0, 0, 9, 8);
    const px = tctx.getImageData(0, 0, 9, 8).data;
    const gray = new Uint8Array(72).map((_, k) => Math.round(0.299 * px[k * 4] + 0.587 * px[k * 4 + 1] + 0.114 * px[k * 4 + 2]));
    out.push({ thumb: c.toDataURL("image/jpeg", 0.7), ink, text, textChars: text.replace(/\s/g, "").length, hash: dHash(gray) });
    onProgress(i);
  }
  return out;
}

async function copy(src: PDFDocument, indices: number[]) {
  const doc = await PDFDocument.create();
  for (const p of await doc.copyPages(src, indices)) doc.addPage(p);
  return doc.save();
}

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { ignoreEncryption: true });

/** PDF with only the given pages, in order. */
export async function keepPages(bytes: Uint8Array, keep: number[]): Promise<Uint8Array> {
  if (!keep.length) throw new Error("empty");
  return copy(await load(bytes), keep);
}

/**
 * Parts of at most `limit` bytes, as a ZIP. Pages are packed by their size alone, then every part
 * is checked by its real saved size and halved while it is still over (shared fonts/images make
 * the estimate imperfect). Returns the 1-based pages that are over the limit on their own.
 */
export async function splitBySize(bytes: Uint8Array, limit: number, base: string, onProgress: (p: number) => void) {
  const src = await load(bytes);
  const n = src.getPageCount();
  const sizes: number[] = [];
  for (let i = 0; i < n; i++) { sizes.push((await copy(src, [i])).length); onProgress((i + 1) / (n * 2)); }
  const { chunks } = planBySize(sizes, limit);
  const parts: { pages: number[]; data: Uint8Array }[] = [];
  const queue = [...chunks];
  let done = 0;
  while (queue.length) {
    const pages = queue.shift()!;
    const data = await copy(src, pages);
    if (data.length > limit && pages.length > 1) {
      const h = Math.ceil(pages.length / 2);
      queue.unshift(pages.slice(0, h), pages.slice(h));
      continue;
    }
    parts.push({ pages, data });
    done += pages.length;
    onProgress(0.5 + done / (n * 2));
  }
  const oversized = parts.filter((p) => p.data.length > limit).map((p) => p.pages[0] + 1);
  const pad = Math.max(2, String(parts.length).length);
  const files = parts.map((p, i) => ({ name: `${base}-${String(i + 1).padStart(pad, "0")}.pdf`, data: p.data }));
  return { zip: zip(files), parts: parts.map((p) => ({ pages: p.pages.length, bytes: p.data.length })), oversized };
}

/** The document outline with each bookmark resolved to a 0-based page (null when it points nowhere). */
export async function readOutline(doc: PDFDocumentProxy): Promise<OutlineNode[]> {
  type Item = Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>[number];
  const resolve = async (it: Item): Promise<OutlineNode> => {
    let page: number | null = null;
    try {
      const dest = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
      const ref = dest?.[0];
      if (typeof ref === "number") page = ref;
      else if (ref && typeof ref === "object") page = await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0]);
    } catch { page = null; }
    return { title: it.title ?? "", page, items: await Promise.all((it.items ?? []).map(resolve)) };
  };
  return Promise.all(((await doc.getOutline()) ?? []).map(resolve));
}

/** One PDF per range, as a ZIP. */
export async function splitByRanges(bytes: Uint8Array, ranges: Range[], names: string[]) {
  const src = await load(bytes);
  const files = [];
  for (const [i, r] of ranges.entries()) files.push({ name: names[i], data: await copy(src, Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start + k)) });
  return zip(files);
}
