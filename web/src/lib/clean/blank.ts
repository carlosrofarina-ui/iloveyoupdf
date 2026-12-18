/** Blank-page detection on a rendered page (RGBA), tolerant of scan noise. */

export type Sensitivity = "low" | "medium" | "high";
/** Max share of ink pixels for a page to still count as blank. */
export const SENSITIVITY: Record<Sensitivity, number> = { low: 0.0005, medium: 0.002, high: 0.008 };

/**
 * Share of "ink" pixels: darker than the paper by a clear margin. The paper tone is the 90th
 * percentile of luminance (gray scans count as paper), a 4% margin is ignored (scanner edges,
 * punch holes) and isolated dark pixels (dust, JPEG speckle) are discarded.
 */
export function inkRatio(rgba: Uint8ClampedArray, w: number, h: number): number {
  const lum = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const a = rgba[o + 3] / 255;
    // transparent = white paper
    const v = Math.round((0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) * a + 255 * (1 - a));
    lum[i] = v; hist[v]++;
  }
  let acc = 0, paper = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= w * h * 0.9) { paper = v; break; } }
  const cut = paper - 48;
  const mx = Math.ceil(w * 0.04), my = Math.ceil(h * 0.04);
  const ink = (x: number, y: number) => lum[y * w + x] < cut;
  let count = 0, area = 0;
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    area++;
    if (!ink(x, y)) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && ink(x + dx, y + dy)) { near = true; break; }
    }
    if (near) count++;
  }
  return area ? count / area : 0;
}

/** A page with real text (≥3 visible characters) is never blank. */
export const isBlank = (ratio: number, textChars: number, level: Sensitivity) =>
  textChars < 3 && ratio <= SENSITIVITY[level];
