/**
 * Objects of the PDF editor. Like the signer, every box lives in "view" space:
 * fractions (0..1) of the page as displayed, origin top-left, y down.
 */
export type FontId = "helvetica" | "times" | "courier";
export const FONTS: FontId[] = ["helvetica", "times", "courier"];
export const CSS_FONT: Record<FontId, string> = {
  helvetica: "Helvetica, Arial, sans-serif",
  times: "'Times New Roman', Times, serif",
  courier: "'Courier New', Courier, monospace",
};
export const LINE_HEIGHT = 1.2;

export type ShapeKind = "rect" | "ellipse" | "line" | "arrow";
export type MarkKind = "highlight" | "underline" | "strike";
export type Kind = "text" | "image" | "ink" | ShapeKind | MarkKind;
export const SHAPES: ShapeKind[] = ["rect", "ellipse", "line", "arrow"];
export const MARKS: MarkKind[] = ["highlight", "underline", "strike"];

interface Box { id: number; page: number; x: number; y: number; w: number; h: number }
export interface TextObj extends Box { kind: "text"; text: string; font: FontId; bold: boolean; size: number; color: string }
export interface ImageObj extends Box { kind: "image"; url: string }
export interface ShapeObj extends Box { kind: ShapeKind; color: string; fill: string | null; width: number; /** line/arrow go bottom-left → top-right */ flip: boolean }
export interface InkObj extends Box { kind: "ink"; color: string; width: number; /** strokes, points as fractions of the box */ strokes: [number, number][][] }
export interface MarkObj extends Box { kind: MarkKind; color: string }
export type EditObj = TextObj | ImageObj | ShapeObj | InkObj | MarkObj;

export type FieldValue = string | boolean | string[];
export interface FormField {
  name: string;
  type: "text" | "checkbox" | "radio" | "dropdown" | "list";
  value: FieldValue;
  options?: string[];
  multiline?: boolean;
  readOnly?: boolean;
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Box from two drag corners (fractions); remembers whether the drag went up-right for lines. */
export function boxFromDrag(a: { x: number; y: number }, b: { x: number; y: number }) {
  const x = clamp01(Math.min(a.x, b.x)), y = clamp01(Math.min(a.y, b.y));
  const w = clamp01(Math.max(a.x, b.x)) - x, h = clamp01(Math.max(a.y, b.y)) - y;
  const flip = (b.x - a.x) * (b.y - a.y) < 0;
  return { x, y, w, h, flip };
}

/** Bounding box of free-hand strokes given in page fractions; returns strokes relative to the box. */
export function inkBox(strokes: [number, number][][], pad = 0.002) {
  const pts = strokes.flat();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  const w = Math.max(Math.max(...xs) - x + pad, 0.004), h = Math.max(Math.max(...ys) - y + pad, 0.004);
  return { x, y, w, h, strokes: strokes.map((s) => s.map(([px, py]) => [(px - x) / w, (py - y) / h] as [number, number])) };
}

/** Move/resize keeping the box on the page and not smaller than a few points. */
export function moveBox<T extends EditObj>(o: T, dx: number, dy: number): T {
  return { ...o, x: Math.min(Math.max(o.x + dx, -o.w / 2), 1 - o.w / 2), y: Math.min(Math.max(o.y + dy, -o.h / 2), 1 - o.h / 2) };
}

/** Resize from corner 0..3 (tl, tr, br, bl). Text scales its font with the height. */
export function resizeBox<T extends EditObj>(o: T, corner: number, dx: number, dy: number): T {
  const sx = corner === 1 || corner === 2 ? 1 : -1, sy = corner >= 2 ? 1 : -1;
  let w = Math.max(o.w + sx * dx, 0.01), h = Math.max(o.h + sy * dy, 0.004);
  if (o.kind === "text") {
    const k = h / o.h;
    w = o.w * k; h = o.h * k;
    const x = sx < 0 ? o.x + o.w - w : o.x, y = sy < 0 ? o.y + o.h - h : o.y;
    return { ...o, x, y, w, h, size: Math.max(4, Math.round(o.size * k * 10) / 10) };
  }
  const x = sx < 0 ? o.x + o.w - w : o.x, y = sy < 0 ? o.y + o.h - h : o.y;
  return { ...o, x, y, w, h };
}

/** Undo/redo stack of immutable snapshots. */
export interface History<T> { past: T[]; present: T; future: T[] }
export const history = <T>(present: T): History<T> => ({ past: [], present, future: [] });
export function commit<T>(h: History<T>, next: T, limit = 100): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
}
/** Change the present without a new undo step (e.g. while dragging). */
export const amend = <T>(h: History<T>, next: T): History<T> => ({ ...h, present: next });
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** "#rrggbb" → 0..1 components. */
export function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex) ?? ["", "00", "00", "00"];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
}

/** Can Helvetica/Times/Courier (WinAnsi) draw this text? Otherwise it goes in as an image. */
export const winAnsiSafe = (s: string) => /^[\n\x20-\x7e\xa0-\xff€‘’“”–—…•]*$/.test(s);

export const editedName = (name: string) => `${name.replace(/\.[^.]+$/, "") || "documento"}-editado.pdf`;

/** After a drag that amended the present, record the state from before the drag as one undo step. */
export function settle<T>(h: History<T>, before: T, limit = 100): History<T> {
  if (before === h.present) return h;
  return { past: [...h.past, before].slice(-limit), present: h.present, future: [] };
}
