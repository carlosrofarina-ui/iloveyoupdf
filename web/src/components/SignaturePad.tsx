"use client";
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";

/** Freehand signature drawn on a canvas; exported as a transparent PNG. */
export function SignaturePad({ register }: { register: (fn: () => Promise<Blob | null>) => void }) {
  const t = useTranslations("tool");
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    register(() => new Promise((res) => {
      if (!drawn.current || !canvas.current) return res(null);
      canvas.current.toBlob((b) => res(b), "image/png");
    }));
  }, [register]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  const draw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const ctx = e.currentTarget.getContext("2d")!;
    const p = point(e);
    ctx.strokeStyle = "#1b2539"; ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p; drawn.current = true;
  };
  const clear = () => {
    const c = canvas.current; if (!c) return;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height); drawn.current = false;
  };

  return (
    <section aria-labelledby="sig-h">
      <h2 id="sig-h" className="font-display text-xl font-semibold">{t("signTitle")}</h2>
      <p id="sig-d" className="text-sm text-ink/70 dark:text-white/65">{t("signHint")}</p>
      <canvas ref={canvas} width={600} height={200} aria-describedby="sig-d" role="img" aria-label={t("signTitle")}
        className="mt-3 w-full max-w-[600px] aspect-[3/1] rounded-2xl bg-white border-2 border-ink/15 touch-none cursor-crosshair"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = point(e); }}
        onPointerMove={draw} onPointerUp={() => (last.current = null)} onPointerLeave={() => (last.current = null)} />
      <button type="button" onClick={clear} className="mt-2 font-semibold underline underline-offset-4">{t("signClear")}</button>
    </section>
  );
}
