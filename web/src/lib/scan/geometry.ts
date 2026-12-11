/** Pure image geometry for the scanner: document detection, perspective warp and filters. */
export type Pt = { x: number; y: number };
/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];
export type Gray = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
export type Rgba = { data: Uint8ClampedArray; width: number; height: number };
export type Filter = "original" | "enhanced" | "gray" | "bw" | "whiteboard";
export const FILTERS: Filter[] = ["original", "enhanced", "gray", "bw", "whiteboard"];

export const fullQuad = (w: number, h: number): Quad => [
  { x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h },
];

export const insetQuad = (w: number, h: number, f = 0.06): Quad => [
  { x: w * f, y: h * f }, { x: w * (1 - f), y: h * f }, { x: w * (1 - f), y: h * (1 - f) }, { x: w * f, y: h * (1 - f) },
];

export function toGray(img: Rgba): Gray {
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (img.data[i] * 77 + img.data[i + 1] * 150 + img.data[i + 2] * 29) >> 8;
  return { data: out, width: img.width, height: img.height };
}

export function otsu(g: Gray): number {
  const hist = new Array(256).fill(0);
  for (const v of g.data) hist[v]++;
  const total = g.data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/**
 * Finds the paper sheet: the largest bright connected region (Otsu threshold),
 * then its extreme corners. Returns null when nothing plausible is found.
 */
export function detectQuad(g: Gray): Quad | null {
  const { width: w, height: h, data } = g;
  const thr = otsu(g);
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i] > thr ? 1 : 0;
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let bestId = 0, bestSize = 0, id = 0;
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    id++;
    let top = 0, size = 0;
    stack[top++] = s;
    label[s] = id;
    while (top) {
      const p = stack[--top];
      size++;
      const x = p % w, y = (p / w) | 0;
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = id; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = id; stack[top++] = p - w; }
      if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = id; stack[top++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; bestId = id; }
  }
  const frac = bestSize / (w * h);
  if (!bestId || frac < 0.1 || frac > 0.97) return null;
  let tl = { s: Infinity, p: { x: 0, y: 0 } }, br = { s: -Infinity, p: { x: 0, y: 0 } };
  let tr = { s: -Infinity, p: { x: 0, y: 0 } }, bl = { s: Infinity, p: { x: 0, y: 0 } };
  for (let p = 0; p < label.length; p++) {
    if (label[p] !== bestId) continue;
    const x = p % w, y = (p / w) | 0;
    if (x + y < tl.s) tl = { s: x + y, p: { x, y } };
    if (x + y > br.s) br = { s: x + y, p: { x: x + 1, y: y + 1 } };
    if (x - y > tr.s) tr = { s: x - y, p: { x: x + 1, y } };
    if (x - y < bl.s) bl = { s: x - y, p: { x, y: y + 1 } };
  }
  return [tl.p, tr.p, br.p, bl.p];
}

export const scaleQuad = (q: Quad, f: number): Quad => q.map((p) => ({ x: p.x * f, y: p.y * f })) as Quad;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Output size of a rectified quad (longest opposite edges). */
export function quadSize(q: Quad): { width: number; height: number } {
  return {
    width: Math.max(1, Math.round(Math.max(dist(q[0], q[1]), dist(q[3], q[2])))),
    height: Math.max(1, Math.round(Math.max(dist(q[0], q[3]), dist(q[1], q[2])))),
  };
}

/** Homography H (row-major 3x3, h33=1) mapping src[i] → dst[i]. */
export function homography(src: Quad, dst: Quad): number[] {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i], { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error("degenerate quad");
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1];
}

export function applyH(H: number[], p: Pt): Pt {
  const d = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / d, y: (H[3] * p.x + H[4] * p.y + H[5]) / d };
}

/** Rectifies `quad` of `src` into an out.width × out.height image (bilinear). */
export function warp(src: Rgba, quad: Quad, outW: number, outH: number): Rgba {
  const H = homography(fullQuad(outW, outH), quad);
  const out = new Uint8ClampedArray(outW * outH * 4);
  const { width: sw, height: sh, data: s } = src;
  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = applyH(H, { x: x + 0.5, y: y + 0.5 });
      const fx = Math.min(sw - 1, Math.max(0, p.x - 0.5)), fy = Math.min(sh - 1, Math.max(0, p.y - 0.5));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(sw - 1, x0 + 1), y1 = Math.min(sh - 1, y0 + 1);
      const ax = fx - x0, ay = fy - y0;
      const o = (y * outW + x) * 4;
      const i00 = (y0 * sw + x0) * 4, i10 = (y0 * sw + x1) * 4, i01 = (y1 * sw + x0) * 4, i11 = (y1 * sw + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * ax;
        const bot = s[i01 + c] + (s[i11 + c] - s[i01 + c]) * ax;
        out[o + c] = top + (bot - top) * ay;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: outW, height: outH };
}

/** Applies a filter in place ("whiteboard" lives in modes.ts: see `finish`). */
export function applyFilter(img: Rgba, f: Filter): Rgba {
  const d = img.data;
  if (f === "original" || f === "whiteboard") return img;
  if (f === "gray") {
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    return img;
  }
  if (f === "enhanced") {
    // per-channel 1%–99% stretch, then a slight brightening curve (paper → white)
    for (let c = 0; c < 3; c++) {
      const hist = new Array(256).fill(0);
      for (let i = c; i < d.length; i += 4) hist[d[i]]++;
      const n = d.length / 4;
      let lo = 0, hi = 255, acc = 0;
      for (; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++);
      acc = 0;
      for (; hi > 0 && (acc += hist[hi]) < n * 0.04; hi--);
      const span = Math.max(1, hi - lo);
      for (let i = c; i < d.length; i += 4) d[i] = 255 * Math.pow(Math.min(1, Math.max(0, (d[i] - lo) / span)), 0.85);
    }
    return img;
  }
  // bw: adaptive mean threshold via integral image
  const g = toGray(img);
  const { width: w, height: h } = img;
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g.data[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(4, Math.round(Math.max(w, h) / 32));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const sum = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const v = g.data[y * w + x] < mean - 12 ? 0 : 255;
      const o = (y * w + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = v;
    }
  }
  return img;
}

/** Rotates corner order for a 90° clockwise turn of an image w×h (returns the new quad in the rotated frame). */
export function rotateQuad90(q: Quad, h: number): Quad {
  const r = q.map((p) => ({ x: h - p.y, y: p.x }));
  return [r[3], r[0], r[1], r[2]];
}

/** Moves corner i; in rectangle mode keeps the quad axis-aligned. */
export function moveCorner(q: Quad, i: number, p: Pt, rect: boolean): Quad {
  const n = q.map((c) => ({ ...c })) as Quad;
  n[i] = p;
  if (rect) {
    const vert = [3, 2, 1, 0][i]; // shares x
    const horiz = [1, 0, 3, 2][i]; // shares y
    n[vert].x = p.x;
    n[horiz].y = p.y;
  }
  return n;
}

export function boundingRect(q: Quad): Quad {
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}
