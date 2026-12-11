"use client";
import { useEffect, useRef } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export interface Field { page: number; x: number; y: number; w: number; h: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One PDF page with its signature fields (fractions of the displayed page). Editable for the owner, read-only for the signer. */
export function FieldPage({ doc, page, setPage, fields, onChange }: {
  doc: PDFDocumentProxy; page: number; setPage: (n: number) => void; fields: Field[]; onChange?: (f: Field[]) => void;
}) {
  const t = useTranslations("signreq");
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; mode: "move" | "size"; sx: number; sy: number; f: Field } | null>(null);
  const aspect = useRef(1.414);

  useEffect(() => {
    let task: { cancel: () => void } | null = null;
    let live = true;
    doc.getPage(page + 1).then((p) => {
      if (!live || !canvas.current || !wrap.current) return;
      const base = p.getViewport({ scale: 1 });
      aspect.current = base.height / base.width;
      const scale = (wrap.current.clientWidth * (window.devicePixelRatio || 1)) / base.width;
      const vp = p.getViewport({ scale });
      canvas.current.width = vp.width;
      canvas.current.height = vp.height;
      const r = p.render({ canvas: canvas.current, viewport: vp });
      task = r;
      r.promise.catch(() => {});
    });
    return () => { live = false; task?.cancel(); };
  }, [doc, page]);

  const frac = (e: React.PointerEvent) => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const add = (e: React.PointerEvent) => {
    if (!onChange || e.target !== e.currentTarget) return;
    const p = frac(e);
    const w = 0.3, h = (w / 3) / aspect.current; // 3:1 in real proportions
    onChange([...fields, { page, x: clamp(p.x - w / 2, 0, 1 - w), y: clamp(p.y - h / 2, 0, 1 - h), w, h }]);
  };
  const start = (e: React.PointerEvent, i: number, mode: "move" | "size") => {
    if (!onChange) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = frac(e);
    drag.current = { i, mode, sx: p.x, sy: p.y, f: fields[i] };
  };
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !onChange) return;
    const p = frac(e);
    const dx = p.x - d.sx, dy = p.y - d.sy;
    const f = d.mode === "move"
      ? { ...d.f, x: clamp(d.f.x + dx, 0, 1 - d.f.w), y: clamp(d.f.y + dy, 0, 1 - d.f.h) }
      : { ...d.f, w: clamp(d.f.w + dx, 0.05, 1 - d.f.x), h: clamp(d.f.h + dy, 0.015, 1 - d.f.y) };
    onChange(fields.map((x, k) => (k === d.i ? f : x)));
  };

  const total = doc.numPages;
  return (
    <div>
      <div ref={wrap} className={`relative w-full bg-white rounded-xl shadow-lg overflow-hidden select-none ${onChange ? "cursor-crosshair" : ""}`}
        onPointerDown={add} onPointerMove={moveTo} onPointerUp={() => (drag.current = null)} data-testid="field-page">
        <canvas ref={canvas} className="block w-full h-auto pointer-events-none" aria-label={t("page", { n: page + 1, total })} role="img" />
        {fields.map((f, i) => f.page === page && (
          <div key={i} data-testid="sign-field"
            className={`absolute rounded-md border-2 border-dashed border-heart bg-heart/10 grid place-items-center ${onChange ? "cursor-move touch-none" : ""}`}
            style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
            onPointerDown={(e) => start(e, i, "move")}>
            <span className="rounded-full hero-wash text-white text-[11px] sm:text-xs font-bold px-2 py-0.5 whitespace-nowrap">{t("here")}</span>
            {onChange && (
              <>
                <button type="button" aria-label={t("removeField")} onPointerDown={(e) => e.stopPropagation()} onClick={() => onChange(fields.filter((_, k) => k !== i))}
                  className="absolute -top-3 -end-3 size-6 grid place-items-center rounded-full bg-ink text-white"><X className="size-3.5" aria-hidden /></button>
                <span aria-hidden onPointerDown={(e) => start(e, i, "size")} className="absolute -bottom-1.5 -end-1.5 size-4 rounded-sm bg-heart cursor-nwse-resize" />
              </>
            )}
          </div>
        ))}
      </div>
      {total > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm font-medium">
          <button type="button" aria-label={t("prev")} disabled={page === 0} onClick={() => setPage(page - 1)} className="size-9 grid place-items-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-40"><ChevronLeft className="size-5 rtl:rotate-180" aria-hidden /></button>
          <span>{t("page", { n: page + 1, total })}</span>
          <button type="button" aria-label={t("next")} disabled={page === total - 1} onClick={() => setPage(page + 1)} className="size-9 grid place-items-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-40"><ChevronRight className="size-5 rtl:rotate-180" aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
