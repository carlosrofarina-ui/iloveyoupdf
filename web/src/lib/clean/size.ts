/** Split by size: greedy packing of pages (by their estimated bytes) into parts under a limit. */
export function planBySize(pageSizes: number[], limit: number): { chunks: number[][]; oversized: number[] } {
  const chunks: number[][] = [];
  const oversized: number[] = [];
  let cur: number[] = [], sum = 0;
  pageSizes.forEach((s, i) => {
    if (s > limit) {
      if (cur.length) chunks.push(cur);
      chunks.push([i]); oversized.push(i); cur = []; sum = 0;
      return;
    }
    if (cur.length && sum + s > limit) { chunks.push(cur); cur = []; sum = 0; }
    cur.push(i); sum += s;
  });
  if (cur.length) chunks.push(cur);
  return { chunks, oversized };
}

export const MB = 1024 * 1024;
