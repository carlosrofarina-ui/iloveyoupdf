import type { PDFFont, PDFPage } from "pdf-lib";
import type { CsvTable } from "./csv";

export type Orientation = "auto" | "portrait" | "landscape";
export interface CsvPdfOptions { orientation: Orientation; monospace: boolean }

/** More columns than this switch "auto" to landscape. */
export const LANDSCAPE_FROM = 7;
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 36;

export const isLandscape = (columns: number, o: Orientation) => o === "landscape" || (o === "auto" && columns >= LANDSCAPE_FROM);

const CP1252 = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** The standard PDF fonts only encode Windows-1252: anything else becomes "?" instead of throwing. */
export function winAnsi(s: string): string {
  let out = "";
  for (const ch of s.replace(/[\t\r\n]+/g, " ")) {
    const c = ch.codePointAt(0)!;
    out += (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || CP1252.includes(ch) ? ch : "?";
  }
  return out;
}

function fit(text: string, font: PDFFont, size: number, width: number): string {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (font.widthOfTextAtSize(text.slice(0, mid) + "…", size) <= width) lo = mid; else hi = mid - 1;
  }
  return lo ? text.slice(0, lo) + "…" : "";
}

/** Renders the table: header repeated on every page, zebra rows, "page / total" footer. Returns the PDF bytes. */
export async function csvToPdf(table: CsvTable, opts: CsvPdfOptions, title = ""): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(title || "CSV");
  doc.setProducer("iloveyoupdf");
  const font = await doc.embedFont(opts.monospace ? StandardFonts.Courier : StandardFonts.Helvetica);
  const bold = await doc.embedFont(opts.monospace ? StandardFonts.CourierBold : StandardFonts.HelveticaBold);
  const [pw, ph] = isLandscape(table.columns, opts.orientation) ? [A4[1], A4[0]] : A4;
  const size = table.columns > 14 ? 6.5 : table.columns > 9 ? 7.5 : 9;
  const rowH = size * 1.9, pad = 3;
  const header = table.header.map(winAnsi);
  const rows = table.rows.map((r) => r.map(winAnsi));

  // Column widths ∝ widest text (header + first 300 rows), capped, then scaled to the usable width
  const usable = pw - 2 * MARGIN;
  const want = header.map((h, c) => {
    let w = bold.widthOfTextAtSize(h, size);
    for (const r of rows.slice(0, 300)) w = Math.max(w, font.widthOfTextAtSize(r[c] ?? "", size));
    return Math.min(Math.max(w, size * 2), usable * 0.45) + 2 * pad;
  });
  const total = want.reduce((a, b) => a + b, 0);
  const widths = want.map((w) => (w * usable) / total);

  const navy = rgb(0x1b / 255, 0x25 / 255, 0x39 / 255), heart = rgb(1, 0x2d / 255, 0x46 / 255);
  const pages: PDFPage[] = [];
  let page!: PDFPage, y = 0;
  const newPage = () => {
    page = doc.addPage([pw, ph]);
    pages.push(page);
    y = ph - MARGIN;
    page.drawRectangle({ x: MARGIN, y: y - rowH, width: usable, height: rowH, color: rgb(1, 0.93, 0.94) });
    page.drawLine({ start: { x: MARGIN, y: y - rowH }, end: { x: MARGIN + usable, y: y - rowH }, thickness: 1, color: heart });
    let x = MARGIN;
    header.forEach((h, c) => {
      page.drawText(fit(h, bold, size, widths[c] - 2 * pad), { x: x + pad, y: y - rowH + size * 0.6, size, font: bold, color: navy });
      x += widths[c];
    });
    y -= rowH;
  };
  newPage();
  rows.forEach((r, i) => {
    if (y - rowH < MARGIN + 18) newPage();
    if (i % 2) page.drawRectangle({ x: MARGIN, y: y - rowH, width: usable, height: rowH, color: rgb(0.965, 0.965, 0.975) });
    let x = MARGIN;
    r.forEach((v, c) => {
      const s = fit(v, font, size, widths[c] - 2 * pad);
      if (s) page.drawText(s, { x: x + pad, y: y - rowH + size * 0.6, size, font, color: rgb(0.1, 0.1, 0.12) });
      x += widths[c];
    });
    y -= rowH;
  });
  pages.forEach((p, i) => {
    const label = `${i + 1} / ${pages.length}`;
    p.drawText(label, { x: (pw - font.widthOfTextAtSize(label, 8)) / 2, y: MARGIN / 2, size: 8, font, color: rgb(0.4, 0.4, 0.45) });
  });
  return doc.save();
}
