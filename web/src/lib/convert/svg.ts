/** A text run of pdf.js getTextContent(): string, 6-number matrix in PDF user space, advance width. */
export interface TextRun { str: string; transform: number[]; width: number; fontName?: string }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x: number) => String(Math.round(x * 10000) / 10000);

/**
 * One PDF page as SVG: the rendered page as an embedded image plus the real text on top
 * (transparent, selectable and searchable), at the same positions. pdf.js dropped its vector SVG
 * backend and the vector converters (pdf2svg/poppler, MuPDF) are GPL/AGPL: see docs/licencas.md.
 */
export function pageSvg({ width, height, image, texts }: { width: number; height: number; image: string; texts: TextRun[] }): string {
  const runs = texts.filter((t) => t.str.trim()).map((t) => {
    const [a, b, c, d, e, f] = t.transform;
    const scale = Math.hypot(a, b) || 1;
    // flip y: the page's origin is bottom-left in PDF, top-left in SVG; the glyphs keep their orientation
    return `<text transform="matrix(${n(a)} ${n(-b)} ${n(-c)} ${n(d)} ${n(e)} ${n(height - f)})" font-size="1" textLength="${n(t.width / scale)}" lengthAdjust="spacingAndGlyphs">${esc(t.str)}</text>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(width)}pt" height="${n(height)}pt" viewBox="0 0 ${n(width)} ${n(height)}">`,
    `<image href="${esc(image)}" x="0" y="0" width="${n(width)}" height="${n(height)}" preserveAspectRatio="none"/>`,
    runs.length ? `<g fill="transparent" font-family="sans-serif" xml:space="preserve">${runs.join("")}</g>` : "",
    "</svg>",
    "",
  ].join("\n");
}
