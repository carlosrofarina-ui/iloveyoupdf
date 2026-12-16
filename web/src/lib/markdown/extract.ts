import type { PageText, TextItem, LinkBox } from "./convert";

type PdfJs = typeof import("pdfjs-dist");

/** Reads text items (top-down coordinates) and link boxes from every page with pdf.js. */
export async function extractPages(pdfjs: PdfJs, data: Uint8Array): Promise<PageText[]> {
  const doc = await pdfjs.getDocument({ data: data.slice() }).promise;
  const pages: PageText[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const h = page.getViewport({ scale: 1 }).height;
      const content = await page.getTextContent();
      const items: TextItem[] = [];
      for (const it of content.items) {
        if (!("str" in it) || !it.str) continue;
        const [, , c, d, e, f] = it.transform as number[];
        const size = Math.hypot(c, d) || it.height || 10;
        items.push({ str: it.str, x: e, y: h - f, w: it.width, size: Math.round(size * 10) / 10 });
      }
      const links: LinkBox[] = [];
      for (const a of await page.getAnnotations()) {
        if (a.subtype !== "Link" || !a.url) continue;
        const [x1, y1, x2, y2] = a.rect as number[];
        links.push({ x: Math.min(x1, x2), y: h - Math.max(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1), url: a.url });
      }
      pages.push({ items, links });
      page.cleanup();
    }
  } finally {
    await doc.loadingTask.destroy();
  }
  return pages;
}
