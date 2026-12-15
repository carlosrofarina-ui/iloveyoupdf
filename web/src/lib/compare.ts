/** Side-by-side PDF comparison: word-level diff of the text of each page, grouped into numbered differences. */

export type Op = "same" | "add" | "del";
export type Kind = "same" | "added" | "removed" | "changed";

/** Myers O((N+M)·D) diff over any arrays (equality by ===). Beyond `maxD` edits the tail is a plain replace. */
export function myers<T>(a: T[], b: T[], maxD = 4000): Op[] {
  const n = a.length, m = b.length, max = n + m;
  const off = max + 1;
  let v: Int32Array = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= Math.min(max, maxD); d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) { found = d; break; }
    }
    if (found >= 0) break;
  }
  if (found < 0) {
    // too different: common prefix, then remove all / add all
    let p = 0;
    while (p < n && p < m && a[p] === b[p]) p++;
    return [...Array(p).fill("same"), ...Array(n - p).fill("del"), ...Array(m - p).fill("add")];
  }
  const ops: Op[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
    const px = v[off + prevK], py = px - prevK;
    while (x > px && y > py) { ops.push("same"); x--; y--; }
    if (x === px) { ops.push("add"); y--; } else { ops.push("del"); x--; }
  }
  while (x > 0 && y > 0) { ops.push("same"); x--; y--; }
  return ops.reverse();
}

export interface Segment { text: string; kind: Kind; hunk?: number }
export interface Hunk { id: number; kind: Exclude<Kind, "same">; leftPage: number; rightPage: number; removed: string; added: string }
export interface Comparison {
  left: Segment[][];
  right: Segment[][];
  hunks: Hunk[];
  summary: { added: number; removed: number; changed: number };
}

type Tok = { text: string; page: number };
const tokens = (pages: string[]): Tok[] =>
  pages.flatMap((p, page) => p.split(/\s+/).filter(Boolean).map((text) => ({ text, page })));

/** Appends a word to a page, merging with the previous segment of the same kind/hunk. */
function push(side: Segment[][], page: number, text: string, kind: Kind, hunk?: number) {
  const segs = side[page];
  const last = segs[segs.length - 1];
  if (last && last.kind === kind && last.hunk === hunk) last.text += " " + text;
  else segs.push(hunk === undefined ? { text: (segs.length ? " " : "") + text, kind } : { text: (segs.length ? " " : "") + text, kind, hunk });
}

/** Compares two documents given as the text of each page. */
export function comparePages(leftPages: string[], rightPages: string[]): Comparison {
  const a = tokens(leftPages), b = tokens(rightPages);
  const ops = myers(a.map((t) => t.text), b.map((t) => t.text));
  const left: Segment[][] = leftPages.map(() => []);
  const right: Segment[][] = rightPages.map(() => []);
  const hunks: Hunk[] = [];
  let i = 0, j = 0, k = 0;
  while (k < ops.length) {
    if (ops[k] === "same") { push(left, a[i].page, a[i].text, "same"); push(right, b[j].page, b[j].text, "same"); i++; j++; k++; continue; }
    const dels: Tok[] = [], adds: Tok[] = [];
    while (k < ops.length && ops[k] !== "same") {
      if (ops[k] === "del") dels.push(a[i++]); else adds.push(b[j++]);
      k++;
    }
    const kind = dels.length && adds.length ? "changed" : dels.length ? "removed" : "added";
    const id = hunks.length;
    // where the change sits on the other side: the page of the next/previous common word
    const leftPage = dels[0]?.page ?? a[i]?.page ?? a[i - 1]?.page ?? 0;
    const rightPage = adds[0]?.page ?? b[j]?.page ?? b[j - 1]?.page ?? 0;
    hunks.push({ id, kind, leftPage, rightPage, removed: dels.map((t) => t.text).join(" "), added: adds.map((t) => t.text).join(" ") });
    for (const t of dels) push(left, t.page, t.text, kind, id);
    for (const t of adds) push(right, t.page, t.text, kind, id);
  }
  return {
    left, right, hunks,
    summary: {
      added: hunks.filter((h) => h.kind === "added").length,
      removed: hunks.filter((h) => h.kind === "removed").length,
      changed: hunks.filter((h) => h.kind === "changed").length,
    },
  };
}

/** Next/previous difference index, wrapping around. */
export const stepHunk = (current: number, count: number, dir: 1 | -1) =>
  count === 0 ? -1 : current < 0 ? (dir === 1 ? 0 : count - 1) : (current + dir + count) % count;
