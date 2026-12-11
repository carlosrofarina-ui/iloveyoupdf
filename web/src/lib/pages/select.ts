/** Page selection helpers. Pages are 1-based in text, 0-based in sets. */

/** Parses "1,3-5, 8-" into 0-based indices within [0, total). Returns null when the text is invalid. */
export function parseRanges(text: string, total: number): number[] | null {
  const out = new Set<number>();
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  for (const part of parts) {
    const m = /^(\d*)\s*-\s*(\d*)$/.exec(part) ?? /^(\d+)()$/.exec(part);
    if (!m) return null;
    const single = !part.includes("-");
    const a = m[1] ? Number(m[1]) : 1;
    const b = single ? a : m[2] ? Number(m[2]) : total;
    if (a < 1 || b < 1 || a > b || b > total) return null;
    for (let i = a; i <= b; i++) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

/** Formats 0-based indices as compact 1-based ranges: [0,2,3,4] → "1,3-5". */
export function formatRanges(indices: Iterable<number>): string {
  const s = [...new Set(indices)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    parts.push(j === i ? `${s[i] + 1}` : `${s[i] + 1}-${s[j] + 1}`);
    i = j + 1;
  }
  return parts.join(",");
}

/** Pages that remain after removing `selected`. */
export const keptPages = (total: number, selected: number[]) => {
  const drop = new Set(selected);
  return Array.from({ length: total }, (_, i) => i).filter((i) => !drop.has(i));
};
