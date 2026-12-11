/** PDF text items → Markdown, using font size for headings and x-gaps for tables. Pure: no pdf.js here. */

export interface TextItem { str: string; x: number; y: number; w: number; size: number }
export interface LinkBox { x: number; y: number; w: number; h: number; url: string }
export interface PageText { items: TextItem[]; links?: LinkBox[] }

interface Line { y: number; size: number; cells: string[]; text: string; x: number }

const BULLET = /^\s*(?:[•◦▪▫‣●○■□·]\s*|[–\-*]\s+)/;
const ORDERED = /^\s*(\d{1,3})[.)]\s+/;
const URL_RE = /\bhttps?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/g;

const escapeMd = (s: string) => s.replace(/([\\`*_[\]])/g, "\\$1");
/** Text that would start a block construct at the start of a paragraph. */
const escapeStart = (s: string) => s.replace(/^(#{1,6}\s|>|[+-]\s)/, "\\$1").replace(/^(\d+)\.(\s)/, "$1\\.$2");

function linkFor(it: TextItem, links: LinkBox[]) {
  const cx = it.x + it.w / 2;
  const cy = it.y - it.size / 3;
  return links.find((l) => cx >= l.x && cx <= l.x + l.w && cy >= l.y - 2 && cy <= l.y + l.h + 2)?.url;
}

function inline(it: TextItem, links: LinkBox[]): string {
  const url = linkFor(it, links);
  const text = it.str.trim();
  if (url && !/\bhttps?:\/\//.test(text) && /^(https?:|mailto:)/i.test(url)) return `[${escapeMd(text)}](${url})`;
  // bare URLs: keep them clickable, escape the rest
  let out = "", last = 0;
  for (const m of text.matchAll(URL_RE)) {
    out += escapeMd(text.slice(last, m.index)) + `<${m[0]}>`;
    last = m.index! + m[0].length;
  }
  return out + escapeMd(text.slice(last));
}

function toLines(page: PageText): Line[] {
  const links = page.links ?? [];
  const items = page.items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: TextItem[][] = [];
  for (const it of items) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - it.y) <= Math.max(row[0].size, it.size) * 0.4) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const size = Math.max(...row.map((i) => i.size));
    const cells: string[] = [];
    let cur = "", end = -Infinity;
    for (const it of row) {
      const gap = it.x - end;
      const piece = inline(it, links);
      if (cur && gap > size * 1.5) { cells.push(cur); cur = piece; }
      else cur = cur ? cur + (gap > size * 0.15 || /\s$/.test(it.str) ? " " : "") + piece : piece;
      end = it.x + it.w;
    }
    cells.push(cur);
    return { y: row[0].y, size, cells, text: cells.join(" "), x: row[0].x };
  });
}

/** The most common size by amount of text: the body size. */
function bodySize(lines: Line[]) {
  const w = new Map<number, number>();
  for (const l of lines) { const k = Math.round(l.size * 2) / 2; w.set(k, (w.get(k) ?? 0) + l.text.length); }
  return [...w.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

export function toMarkdown(pages: PageText[]): string {
  const all = pages.map(toLines);
  const body = bodySize(all.flat());
  const headingSizes = [...new Set(all.flat().filter((l) => l.size > body * 1.15 && l.text.length < 120).map((l) => Math.round(l.size * 2) / 2))].sort((a, b) => b - a);
  const level = (s: number) => Math.min(headingSizes.indexOf(Math.round(s * 2) / 2) + 1, 6);

  const blocks: string[] = [];
  for (const lines of all) {
    let para: string[] = [];
    let prev: Line | null = null;
    const flush = () => { if (para.length) blocks.push(para.join(" ").replace(/(\w)- (\w)/g, "$1$2")); para = []; };
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      // table: 2+ consecutive lines with the same number (≥2) of cells
      if (l.cells.length >= 2) {
        let j = i;
        while (j + 1 < lines.length && lines[j + 1].cells.length === l.cells.length) j++;
        if (j > i) {
          flush();
          const rows = lines.slice(i, j + 1).map((r) => `| ${r.cells.map((c) => c.replace(/\|/g, "\\|")).join(" | ")} |`);
          rows.splice(1, 0, `| ${l.cells.map(() => "---").join(" | ")} |`);
          blocks.push(rows.join("\n"));
          i = j; prev = lines[j];
          continue;
        }
      }
      const raw = l.text;
      if (l.size > body * 1.15 && raw.length < 120) {
        flush(); blocks.push(`${"#".repeat(level(l.size))} ${raw}`);
      } else if (BULLET.test(raw.replace(/^\\/, ""))) {
        flush(); pushList(blocks, `- ${raw.replace(/^\\/, "").replace(BULLET, "")}`);
      } else if (ORDERED.test(raw.replace(/^\\/, ""))) {
        const r = raw.replace(/^\\/, "");
        flush(); pushList(blocks, `${ORDERED.exec(r)![1]}. ${r.replace(ORDERED, "")}`);
      } else {
        const gap = prev ? l.y - prev.y : 0;
        if (prev && (gap > l.size * 1.8 || gap < 0)) flush();
        // continuation of a list item
        if (!para.length && prev && isList(blocks[blocks.length - 1]) && gap <= l.size * 1.5 && l.x > prev.x + 2) {
          blocks[blocks.length - 1] += " " + raw;
        } else para.push(para.length ? raw : escapeStart(raw));
      }
      prev = l;
    }
    flush();
  }
  return blocks.join("\n\n") + "\n";
}

const isList = (b?: string) => !!b && /^(- |\d+\. )/.test(b);

/** Consecutive list items stay in one block. */
function pushList(blocks: string[], item: string) {
  if (isList(blocks[blocks.length - 1])) blocks[blocks.length - 1] += "\n" + item;
  else blocks.push(item);
}
