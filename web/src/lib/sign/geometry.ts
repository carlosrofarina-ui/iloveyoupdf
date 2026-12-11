/**
 * Screen ↔ PDF geometry for the visual signer.
 *
 * Placed objects are stored in "view" space: fractions (0..1) of the page as it is
 * displayed (after the page's /Rotate is applied), origin top-left, y down. That makes
 * them independent of zoom and device pixel ratio. Only when writing the PDF are they
 * converted to PDF user space (points, origin bottom-left of the unrotated page).
 */

export type Rotation = 0 | 90 | 180 | 270;

export interface PageGeom {
  /** MediaBox (or CropBox) origin and size in points */
  x0: number;
  y0: number;
  width: number;
  height: number;
  /** page /Rotate, clockwise */
  rotate: Rotation;
}

export interface Placement {
  /** top-left corner of the unrotated object box, as a fraction of the displayed page */
  x: number;
  y: number;
  /** box size as a fraction of the displayed page */
  w: number;
  h: number;
  /** extra rotation chosen by the user, clockwise degrees, around the box centre */
  angle: number;
}

export type Matrix = [number, number, number, number, number, number];

export const normRotation = (r: number): Rotation => ((((Math.round(r / 90) * 90) % 360) + 360) % 360) as Rotation;

/** Size of the page as displayed (points). */
export function viewSize(p: PageGeom): { width: number; height: number } {
  return p.rotate % 180 ? { width: p.height, height: p.width } : { width: p.width, height: p.height };
}

/** Displayed point (points, top-left origin, y down) → PDF user space. */
export function viewToPdf(p: PageGeom, u: number, v: number): { x: number; y: number } {
  switch (p.rotate) {
    case 90: return { x: p.x0 + v, y: p.y0 + u };
    case 180: return { x: p.x0 + p.width - u, y: p.y0 + v };
    case 270: return { x: p.x0 + p.width - v, y: p.y0 + p.height - u };
    default: return { x: p.x0 + u, y: p.y0 + p.height - v };
  }
}

/** Screen pixel inside the rendered page → fraction of the displayed page. `scale` = CSS px per point. */
export function screenToFraction(p: PageGeom, scale: number, px: number, py: number): { x: number; y: number } {
  const s = viewSize(p);
  return { x: px / scale / s.width, y: py / scale / s.height };
}

/** Fraction of the displayed page → screen pixel at `scale` CSS px per point. */
export function fractionToScreen(p: PageGeom, scale: number, fx: number, fy: number): { x: number; y: number } {
  const s = viewSize(p);
  return { x: fx * s.width * scale, y: fy * s.height * scale };
}

/**
 * The image matrix (PDF `cm`) that paints a unit-square image exactly over the placement:
 * image bottom-left at (0,0), bottom-right at (1,0), top-left at (0,1).
 */
export function placementMatrix(p: PageGeom, o: Placement): Matrix {
  const s = viewSize(p);
  const w = o.w * s.width, h = o.h * s.height;
  const cx = o.x * s.width + w / 2, cy = o.y * s.height + h / 2;
  const t = (o.angle * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  const at = (pp: number, qq: number) => {
    const dx = (pp - 0.5) * w, dy = (0.5 - qq) * h; // y down on screen
    return viewToPdf(p, cx + dx * cos - dy * sin, cy + dx * sin + dy * cos);
  };
  const o0 = at(0, 0), o1 = at(1, 0), o2 = at(0, 1);
  const r = (n: number) => Math.round(n * 1e4) / 1e4;
  return [r(o1.x - o0.x), r(o1.y - o0.y), r(o2.x - o0.x), r(o2.y - o0.y), r(o0.x), r(o0.y)];
}

/** Keep a placement on the page (its centre, at least) and its size sane. */
export function clampPlacement(o: Placement): Placement {
  const w = Math.min(Math.max(o.w, 0.01), 1), h = Math.min(Math.max(o.h, 0.005), 1);
  const x = Math.min(Math.max(o.x, -w / 2), 1 - w / 2), y = Math.min(Math.max(o.y, -h / 2), 1 - h / 2);
  return { ...o, x, y, w, h };
}

/**
 * Resize from a corner keeping the aspect ratio. `corner` is 0..3 (tl, tr, br, bl);
 * dx/dy are pointer deltas as page fractions; `ratio` = displayed page width / height.
 */
export function resizeFromCorner(o: Placement, corner: number, dx: number, dy: number, ratio: number): Placement {
  const aspect = (o.w * ratio) / o.h; // object width / height in real units
  const sx = corner === 1 || corner === 2 ? 1 : -1, sy = corner >= 2 ? 1 : -1;
  // average the width implied by the horizontal and by the vertical motion
  const w = Math.max(((o.w + sx * dx) + ((o.h + sy * dy) * aspect) / ratio) / 2, 0.02), h = (w * ratio) / aspect;
  const x = sx < 0 ? o.x + o.w - w : o.x, y = sy < 0 ? o.y + o.h - h : o.y;
  return clampPlacement({ ...o, x, y, w, h });
}

/** "1,3-5" → [0,2,3,4] (0-based, in range, unique, sorted). */
export function parsePages(spec: string, count: number): number[] {
  const out = new Set<number>();
  for (const part of spec.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= count) out.add(i - 1);
  }
  return [...out].sort((x, y) => x - y);
}

export const signedName = (name: string) => `${name.replace(/\.[^.]+$/, "") || "documento"}-assinado.pdf`;
