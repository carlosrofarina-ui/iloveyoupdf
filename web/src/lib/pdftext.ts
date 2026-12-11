import { extractPages } from "@/lib/markdown/extract";

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
/** pdf.js legacy build in Node (see next.config.ts for how its files are shipped). */
const load = () => (pdfjs ??= import(/* webpackIgnore: true */ "pdfjs-dist/legacy/build/pdf.mjs").then((m) => m as unknown as PdfJs));

/** Text layer of a PDF (OCR'd PDFs included), pages joined by newlines; "" when unreadable. */
export async function extractPdfText(data: Uint8Array, maxChars = 200_000): Promise<string> {
  try {
    const pages = await extractPages(await load(), data);
    return pages.map((p) => p.items.map((i) => i.str).join(" ").replace(/\s+/g, " ").trim()).join("\n").slice(0, maxChars);
  } catch {
    return "";
  }
}
