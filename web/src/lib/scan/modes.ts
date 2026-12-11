/**
 * Scanner modes and the clean-ups they use. Pure pixel code (no DOM), unit-tested.
 * - document: perspective + enhanced
 * - book: split the open spread at the gutter, flatten the page curve
 * - id: front and back of an ID-1 card on one A4 page
 * - receipt: long strip, high-contrast black & white, page the size of the paper
 * - whiteboard: flat white background, saturated markers
 */
import { applyFilter, toGray, type Filter, type Gray, type Rgba } from "./geometry";
import type { PageSize } from "./pdf";

export type Mode = "document" | "book" | "id" | "receipt" | "whiteboard";
export const MODES: Mode[] = ["document", "book", "id", "receipt", "whiteboard"];
export const MODE: Record<Mode, { filter: Filter; size: PageSize; split?: boolean; flatten?: boolean; pair?: boolean }> = {
  document: { filter: "enhanced", size: "a4" },
  book: { filter: "enhanced", size: "a4", split: true, flatten: true },
  id: { filter: "enhanced", size: "a4", pair: true },
  receipt: { filter: "bw", size: "fit" },
  whiteboard: { filter: "whiteboard", size: "fit" },
};

const clone = (img: Rgba): Rgba => ({ data: new Uint8ClampedArray(img.data), width: img.width, height: img.height });

/** Column of the book's gutter: the darkest (smoothed) column in the middle 30–70%. */
export function findGutter(g: Gray): number {
  const { width: w, height: h, data } = g;
  const col = new Float64Array(w);
  for (let y = Math.floor(h * 0.1); y < h * 0.9; y++) for (let x = 0; x < w; x++) col[x] += data[y * w + x];
  const r = Math.max(1, Math.round(w / 100));
  let best = Math.round(w / 2), bestV = Infinity;
  for (let x = Math.floor(w * 0.3); x < w * 0.7; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += col[Math.min(w - 1, Math.max(0, x + k))];
    // slight bias to the centre so a plain page splits in the middle
    const v = s * (1 + Math.abs(x / w - 0.5) * 0.2);
    if (v < bestV) { bestV = v; best = x; }
  }
  return best;
}

export function crop(img: Rgba, x0: number, x1: number): Rgba {
  const w = x1 - x0, out = new Uint8ClampedArray(w * img.height * 4);
  for (let y = 0; y < img.height; y++) out.set(img.data.subarray((y * img.width + x0) * 4, (y * img.width + x1) * 4), y * w * 4);
  return { data: out, width: w, height: img.height };
}

/** Left and right pages of an open book. */
export function splitSpread(img: Rgba): [Rgba, Rgba] {
  const x = findGutter(toGray(img));
  return [crop(img, 0, x), crop(img, x, img.width)];
}

/** Top/bottom paper edge per column (first/last bright pixel), smoothed. */
export function paperEdges(g: Gray, thr = 128): { top: number[]; bottom: number[] } {
  const { width: w, height: h, data } = g;
  const top: number[] = [], bottom: number[] = [];
  for (let x = 0; x < w; x++) {
    let t = 0, b = h - 1;
    while (t < h - 1 && data[t * w + x] < thr) t++;
    while (b > t && data[b * w + x] < thr) b--;
    top.push(t); bottom.push(b + 1);
  }
  const r = Math.max(2, Math.round(w / 40));
  const smooth = (a: number[]) => a.map((_, i) => { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const j = i + k; if (j >= 0 && j < w) { s += a[j]; n++; } } return s / n; });
  return { top: smooth(top), bottom: smooth(bottom) };
}

/**
 * Reduces page curvature: each column is stretched so that the paper's (curved) top and bottom
 * edges become straight lines at the top and bottom of the image.
 */
export function flattenCurve(img: Rgba): Rgba {
  const { top, bottom } = paperEdges(toGray(img));
  const { width: w, height: h, data } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let x = 0; x < w; x++) {
    const t = top[x], span = Math.max(1, bottom[x] - t);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(h - 1, Math.max(0, t + ((y + 0.5) / h) * span - 0.5));
      const y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), a = sy - y0;
      const o = (y * w + x) * 4, i0 = (y0 * w + x) * 4, i1 = (y1 * w + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = data[i0 + c] * (1 - a) + data[i1 + c] * a;
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * Background (paper) brightness: per-block maximum on a coarse grid, a small blur,
 * then bilinear interpolation back to full size. Returns a Float32Array of luminance.
 */
export function background(g: Gray, block = Math.max(8, Math.round(Math.max(g.width, g.height) / 24))): Float32Array {
  const { width: w, height: h, data } = g;
  const gw = Math.ceil(w / block), gh = Math.ceil(h / block);
  const grid = new Float32Array(gw * gh);
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    // 90th percentile of the block, robust to a few bright specks
    const hist = new Uint32Array(256); let n = 0;
    for (let y = by * block; y < Math.min(h, (by + 1) * block); y++) for (let x = bx * block; x < Math.min(w, (bx + 1) * block); x++) { hist[data[y * w + x]]++; n++; }
    let acc = 0, v = 255;
    for (; v > 0; v--) { acc += hist[v]; if (acc >= n * 0.1) break; }
    grid[by * gw + bx] = v;
  }
  const sm = new Float32Array(grid.length);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < gw && yy < gh) { s += grid[yy * gw + xx]; n++; } }
    sm[y * gw + x] = s / n;
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / block - 0.5)), y0 = Math.floor(fy), y1 = Math.min(gh - 1, y0 + 1), ay = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / block - 0.5)), x0 = Math.floor(fx), x1 = Math.min(gw - 1, x0 + 1), ax = fx - x0;
      const top = sm[y0 * gw + x0] * (1 - ax) + sm[y0 * gw + x1] * ax, bot = sm[y1 * gw + x0] * (1 - ax) + sm[y1 * gw + x1] * ax;
      out[y * w + x] = top * (1 - ay) + bot * ay;
    }
  }
  return out;
}

/** Lighting correction: divides by the estimated paper brightness, so shadows and gradients go white. */
export function normalizeIllumination(img: Rgba): Rgba {
  const bg = background(toGray(img));
  const out = clone(img), d = out.data;
  for (let i = 0, p = 0; p < bg.length; i += 4, p++) {
    const k = 245 / Math.max(24, bg[p]);
    for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * k);
  }
  return out;
}

/** Skin tone (YCbCr rule, as used for hand detection). */
export function isSkin(r: number, g: number, b: number): boolean {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return y > 50 && cb >= 77 && cb <= 127 && cr >= 137 && cr <= 173;
}

/**
 * Finger removal: skin-coloured regions connected to the image border (within `margin` of it)
 * are painted with the surrounding paper colour (a simple inpainting from the inner side).
 */
export function removeFingers(img: Rgba, margin = 0.15): Rgba {
  const { width: w, height: h } = img, out = clone(img), d = out.data;
  const skin = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < skin.length; p++, i += 4) skin[p] = isSkin(d[i], d[i + 1], d[i + 2]) ? 1 : 0;
  const mx = Math.round(w * margin), my = Math.round(h * margin);
  const inBand = (x: number, y: number) => x < mx || y < my || x >= w - mx || y >= h - my;
  const mask = new Uint8Array(w * h), stack: number[] = [];
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) if (skin[y * w + x]) { mask[y * w + x] = 1; stack.push(y * w + x); }
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) if (skin[y * w + x] && !mask[y * w + x]) { mask[y * w + x] = 1; stack.push(y * w + x); }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p / w) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || !inBand(nx, ny)) continue;
      const q = ny * w + nx;
      if (skin[q] && !mask[q]) { mask[q] = 1; stack.push(q); }
    }
  }
  // grow the mask by 2 px to cover the soft edge of the finger
  for (let pass = 0; pass < 2; pass++) {
    const grow = mask.slice();
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!mask[p] && (mask[p - 1] || mask[p + 1] || mask[p - w] || mask[p + w])) grow[p] = 1; }
    mask.set(grow);
  }
  // paper colour: median-ish of non-masked pixels in the band
  let n = 0; const sum = [0, 0, 0];
  for (let p = 0; p < mask.length; p += 7) if (!mask[p] && inBand(p % w, (p / w) | 0) && !skin[p]) { const i = p * 4; if (d[i] + d[i + 1] + d[i + 2] > 450) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; } }
  const paper = n ? sum.map((s) => s / n) : [255, 255, 255];
  for (let p = 0; p < mask.length; p++) if (mask[p]) { const i = p * 4; d[i] = paper[0]; d[i + 1] = paper[1]; d[i + 2] = paper[2]; }
  return out;
}

/** "Remove shadows and fingers". */
export const deshadow = (img: Rgba): Rgba => removeFingers(normalizeIllumination(img));

/** Whiteboard: white background and saturated, darker marker strokes. */
export function whiteboard(img: Rgba): Rgba {
  const out = normalizeIllumination(img), d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const m = (d[i] + d[i + 1] + d[i + 2]) / 3;
    if (m > 215 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 40) { d[i] = d[i + 1] = d[i + 2] = 255; continue; }
    for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, m + (d[i + c] - m) * 1.6 - 25));
  }
  return out;
}

/** ID-1 card (85.60 × 53.98 mm) in points, front in the upper half and back in the lower half. */
export const ID1 = { width: (85.6 / 25.4) * 72, height: (53.98 / 25.4) * 72 };
export function idLayout(pageW: number, pageH: number, aspect = ID1.width / ID1.height) {
  // real size, unless the photo has a very different shape: keep the card's area
  let w = ID1.width, h = w / aspect;
  if (h > ID1.height * 1.3) { h = ID1.height * 1.3; w = h * aspect; }
  const x = (pageW - w) / 2;
  return { front: { x, y: pageH * 0.75 - h / 2, width: w, height: h }, back: { x, y: pageH * 0.25 - h / 2, width: w, height: h } };
}

/** Clean-ups after the perspective warp: optional shadow/finger removal, then the filter. */
export function finish(img: Rgba, filter: Filter, opts: { deshadow?: boolean } = {}): Rgba {
  const base = opts.deshadow ? deshadow(img) : img;
  return filter === "whiteboard" ? whiteboard(base) : applyFilter(base, filter);
}
