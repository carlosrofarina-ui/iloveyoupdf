/** Duplicate pages: same extracted text, or (pages without text) nearly the same picture. */

export const normText = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Difference hash of a 9×8 grayscale thumbnail (row-major): 64 bits. */
export function dHash(gray: Uint8Array): bigint {
  let h = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    h = (h << 1n) | (gray[y * 9 + x] > gray[y * 9 + x + 1] ? 1n : 0n);
  }
  return h;
}

export function hamming(a: bigint, b: bigint): number {
  let x = a ^ b, n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

/** Text shorter than this is too little to tell pages apart: compare pictures instead. */
export const MIN_TEXT = 20;
export const MAX_DISTANCE = 4;

/** Groups (2+ pages, 0-based, ascending) of duplicate pages. */
export function duplicateGroups(pages: { text: string; hash: bigint }[]): number[][] {
  const groups: number[][] = [];
  const used = new Set<number>();
  const norm = pages.map((p) => normText(p.text));
  for (let i = 0; i < pages.length; i++) {
    if (used.has(i)) continue;
    const g = [i];
    const textual = norm[i].length >= MIN_TEXT;
    for (let j = i + 1; j < pages.length; j++) {
      if (used.has(j)) continue;
      const other = norm[j].length >= MIN_TEXT;
      const same = textual ? other && norm[j] === norm[i] : !other && hamming(pages[i].hash, pages[j].hash) <= MAX_DISTANCE;
      if (same) { g.push(j); used.add(j); }
    }
    if (g.length > 1) groups.push(g);
  }
  return groups;
}
