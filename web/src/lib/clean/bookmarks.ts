/** Split by bookmarks: outline → page ranges → file names. Pages are 0-based. */

export interface OutlineNode { title: string; page: number | null; items: OutlineNode[] }
export interface Mark { title: string; level: number; page: number }
export interface Range { title: string | null; start: number; end: number }

export function flattenOutline(items: OutlineNode[], level = 1, out: Mark[] = []): Mark[] {
  for (const it of items) {
    if (it.page !== null && it.page >= 0) out.push({ title: it.title.trim(), level, page: it.page });
    flattenOutline(it.items, level + 1, out);
  }
  return out;
}

export const maxLevel = (marks: Mark[]) => marks.reduce((m, x) => Math.max(m, x.level), 0);

/** One range per distinct start page among bookmarks up to `level`; pages before the first form an untitled part. */
export function chapterRanges(marks: Mark[], level: number, total: number): Range[] {
  const starts = new Map<number, string>();
  for (const m of marks) if (m.level <= level && m.page < total && !starts.has(m.page)) starts.set(m.page, m.title);
  if (!starts.size) return [];
  const pages = [...starts.keys()].sort((a, b) => a - b);
  const out: Range[] = [];
  if (pages[0] > 0) out.push({ title: null, start: 0, end: pages[0] - 1 });
  pages.forEach((p, i) => out.push({ title: starts.get(p)!, start: p, end: i + 1 < pages.length ? pages[i + 1] - 1 : total - 1 }));
  return out;
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();

/** "NN - Title.pdf", unique; the untitled front part uses the file's own name. */
export function fileNames(ranges: { title: string | null }[], base: string): string[] {
  const pad = Math.max(2, String(ranges.length).length);
  const seen = new Map<string, number>();
  return ranges.map((r, i) => {
    let t = safe(r.title ?? "") || safe(base) || "part";
    const k = t.toLowerCase();
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) t += ` (${n})`;
    return `${String(i).padStart(pad, "0")} - ${t}.pdf`;
  });
}
