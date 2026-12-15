"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { canRedo, canUndo, commit, history, redo, undo, type History } from "./history";

export interface Stroke { color: string; width: number; pts: [number, number][] }

/** Repaints the whole drawing from its strokes (so undo/redo is exact). */
export function paint(c: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  for (const s of strokes) {
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width; ctx.fillStyle = s.color;
    if (s.pts.length === 1) { ctx.beginPath(); ctx.arc(s.pts[0][0], s.pts[0][1], s.width / 2, 0, Math.PI * 2); ctx.fill(); continue; }
    ctx.beginPath(); ctx.moveTo(...s.pts[0]);
    for (const p of s.pts.slice(1)) ctx.lineTo(...p);
    ctx.stroke();
  }
}

/**
 * A freehand pad with stroke-by-stroke undo/redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y while focused) and "clear"
 * (itself undoable). `style` is read at the start of each stroke.
 */
export function useStrokePad(style: () => { color: string; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [h, setH] = useState<History<Stroke[]>>(() => history<Stroke[]>([], 200));
  const live = useRef<Stroke | null>(null);

  useEffect(() => { if (ref.current) paint(ref.current, h.present); }, [h.present]);

  const pt = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * e.currentTarget.width, ((e.clientY - r.top) / r.height) * e.currentTarget.height];
  };
  const end = () => {
    const s = live.current;
    live.current = null;
    if (s) setH((x) => commit(x, [...x.present, s]));
  };
  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      live.current = { ...style(), pts: [pt(e)] };
      paint(e.currentTarget, [...h.present, live.current]);
    },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => {
      if (!live.current) return;
      live.current.pts.push(pt(e));
      paint(e.currentTarget, [...h.present, live.current]);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onKeyDown: (e: KeyboardEvent<HTMLCanvasElement>) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); setH(undo); }
      else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); e.stopPropagation(); setH(redo); }
    },
  };
  const clear = useCallback(() => setH((x) => (x.present.length ? commit(x, []) : x)), []);
  /** Start over without keeping history (after the drawing was used). */
  const reset = useCallback(() => setH(history<Stroke[]>([], 200)), []);

  return {
    ref, handlers, clear, reset,
    undo: () => setH(undo), redo: () => setH(redo),
    canUndo: canUndo(h), canRedo: canRedo(h), drawn: h.present.length > 0, count: h.present.length,
  };
}
