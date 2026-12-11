import { extractPages } from "@/lib/markdown/extract";
import { toBlocks } from "./blocks";
import { overlay } from "./render";
import { translateTexts, type Lang } from "./libre";

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
/** pdf.js legacy build runs in Node (no DOM, no worker thread). */
export const serverPdfjs = () =>
  (pdfjs ??= import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs").then((m) => m as unknown as PdfJs));

export const MAX_TRANSLATE_PAGES = () => Number(process.env.TRANSLATE_MAX_PAGES ?? 50);

export class TooManyPages extends Error {}

/** Extracts text blocks from the PDF, translates them and writes them back over the originals. */
export async function translatePdf(data: Uint8Array, source: Lang | "auto", target: Lang, fetchImpl: typeof fetch = fetch): Promise<{ pdf: Uint8Array; blocks: number }> {
  const pages = await extractPages(await serverPdfjs(), data);
  if (pages.length > MAX_TRANSLATE_PAGES()) throw new TooManyPages();
  const blocks = toBlocks(pages);
  const translated = await translateTexts(blocks.map((b) => b.text), source, target, fetchImpl);
  return { pdf: await overlay(data, blocks, translated), blocks: blocks.length };
}

/** Plain text of a PDF (one string per page), for search indexes. */
export async function pdfText(data: Uint8Array): Promise<string[]> {
  const pages = await extractPages(await serverPdfjs(), data);
  return toBlocks(pages).reduce<string[]>((acc, b) => ((acc[b.page] = (acc[b.page] ? acc[b.page] + "\n" : "") + b.text), acc), Array(pages.length).fill(""));
}
