/**
 * Pages chosen by the user, 1-based, in the order typed and without repeats.
 * "" / "all" = every page; "1-3,5", "4-" (to the end) and "3-1" (backwards) are understood.
 * Returns null when a page is out of range or a part can't be read.
 */
export function parsePages(spec: string, count: number): number[] | null {
  const s = spec.trim().toLowerCase();
  if (!s || s === "all") return Array.from({ length: count }, (_, i) => i + 1);
  const out: number[] = [];
  const push = (n: number) => { if (!out.includes(n)) out.push(n); };
  for (const raw of s.split(/[,;\s]+/)) {
    if (!raw) continue;
    const m = /^(\d+)(?:-(\d*))?$/.exec(raw);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : m[2] === "" ? count : Number(m[2]);
    if (a < 1 || b < 1 || a > count || b > count) return null;
    const step = a <= b ? 1 : -1;
    for (let n = a; n !== b + step; n += step) push(n);
  }
  return out.length ? out : null;
}
