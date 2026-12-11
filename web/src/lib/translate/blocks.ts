import type { PageText, TextItem } from "@/lib/markdown/convert";

/** A paragraph-ish run of text with its box in top-down page coordinates (points). */
export interface Block {
  page: number;
  x: number;
  top: number;
  w: number;
  h: number;
  size: number;
  text: string;
}

interface Line { items: TextItem[]; y: number; size: number; x0: number; x1: number }

const join = (items: TextItem[]) =>
  items.reduce((s, it, i) => {
    if (i === 0) return it.str;
    const prev = items[i - 1];
    const gap = it.x - (prev.x + prev.w);
    return s + (gap > prev.size * 0.15 && !s.endsWith(" ") && !it.str.startsWith(" ") ? " " : "") + it.str;
  }, "");

/** Groups pdf.js text items into lines, then lines into blocks (same font size, close together, overlapping columns). */
export function toBlocks(pages: PageText[]): Block[] {
  const out: Block[] = [];
  pages.forEach((p, pageIndex) => {
    const items = p.items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
    const lines: Line[] = [];
    for (const it of items) {
      const line = lines.find((l) => Math.abs(l.y - it.y) < Math.max(l.size, it.size) * 0.5 && it.x >= l.x0 - 1 && it.x - l.x1 < it.size * 3);
      if (line) {
        line.items.push(it);
        line.x1 = Math.max(line.x1, it.x + it.w);
        line.x0 = Math.min(line.x0, it.x);
        line.size = Math.max(line.size, it.size);
      } else lines.push({ items: [it], y: it.y, size: it.size, x0: it.x, x1: it.x + it.w });
    }
    lines.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    let cur: { lines: Line[] } | null = null;
    const flush = () => {
      if (!cur) return;
      const ls = cur.lines;
      const x = Math.min(...ls.map((l) => l.x0));
      const top = ls[0].y - ls[0].size;
      const bottom = ls[ls.length - 1].y + ls[ls.length - 1].size * 0.25;
      const size = ls.reduce((s, l) => s + l.size, 0) / ls.length;
      const text = ls.map((l) => join([...l.items].sort((a, b) => a.x - b.x)).trim()).join(" ").replace(/\s+/g, " ").replace(/- (\p{Ll})/gu, "$1");
      out.push({ page: pageIndex, x, top, w: Math.max(...ls.map((l) => l.x1)) - x, h: bottom - top, size, text });
      cur = null;
    };
    for (const l of lines) {
      const last: Line | undefined = cur?.lines[cur.lines.length - 1];
      const sameBlock = last && Math.abs(last.size - l.size) < 0.6 && l.y - last.y < l.size * 1.8 && l.x0 < last.x1 && l.x1 > last.x0;
      if (!sameBlock) flush();
      if (!cur) cur = { lines: [] };
      cur.lines.push(l);
    }
    flush();
  });
  return out;
}
