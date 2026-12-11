import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Block } from "./blocks";

/** Helvetica only encodes WinAnsi: keep Latin text (pt/en/es are fine), replace anything else. */
export const winAnsi = (s: string) =>
  s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/** Word-wraps `text` to `width` at `size`. */
export function wrap(font: PDFFont, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && font.widthOfTextAtSize(next, size) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Largest font size (≤ the original) whose wrapped lines fit the box. */
export function fit(font: PDFFont, text: string, block: Pick<Block, "w" | "h" | "size">): { size: number; lines: string[] } {
  const width = Math.max(block.w, 20);
  for (let size = block.size; size > 4; size -= 0.5) {
    const lines = wrap(font, text, size, width);
    const widest = Math.max(...lines.map((l) => font.widthOfTextAtSize(l, size)));
    if (lines.length * size * 1.15 <= block.h + size * 0.35 && widest <= width + 1) return { size, lines };
  }
  return { size: 4, lines: wrap(font, text, 4, width) };
}

/** Covers each original block with white and writes its translation in the same box. */
export async function overlay(pdf: Uint8Array, blocks: Block[], translated: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  blocks.forEach((b, i) => {
    const page = pages[b.page];
    const text = winAnsi(translated[i] ?? "").trim();
    if (!page || !text) return;
    const H = page.getHeight();
    const pad = 1;
    page.drawRectangle({ x: b.x - pad, y: H - b.top - b.h - pad, width: b.w + pad * 2, height: b.h + pad * 2, color: rgb(1, 1, 1) });
    const { size, lines } = fit(font, text, b);
    lines.forEach((line, k) => page.drawText(line, { x: b.x, y: H - b.top - size * (k + 1) * 1.15 + size * 0.2, size, font, color: rgb(0.1, 0.1, 0.12) }));
  });
  return doc.save();
}
