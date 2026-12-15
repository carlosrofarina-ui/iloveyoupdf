"use client";
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Redo2, Undo2 } from "lucide-react";
import { useStrokePad } from "@/lib/sign/strokes";

const STYLE = { color: "#1b2539", width: 4 };

/** Freehand signature drawn on a canvas, with stroke-by-stroke undo/redo; exported as a transparent PNG. */
export function SignaturePad({ register }: { register: (fn: () => Promise<Blob | null>) => void }) {
  const t = useTranslations("tool");
  const pad = useStrokePad(() => STYLE);
  const drawn = useRef(false);
  drawn.current = pad.drawn;
  const canvas = pad.ref;

  useEffect(() => {
    register(() => new Promise((res) => {
      if (!drawn.current || !canvas.current) return res(null);
      canvas.current.toBlob((b) => res(b), "image/png");
    }));
  }, [register, canvas]);

  const btn = "size-9 grid place-items-center rounded-full border-2 border-ink/10 dark:border-white/15 hover:border-heart disabled:opacity-30";
  return (
    <section aria-labelledby="sig-h">
      <h2 id="sig-h" className="font-display text-xl font-semibold">{t("signTitle")}</h2>
      <p id="sig-d" className="text-sm text-ink/70 dark:text-white/65">{t("signHint")}</p>
      <canvas ref={canvas} width={600} height={200} aria-describedby="sig-d" role="img" aria-label={`${t("signTitle")}. ${t("signKeys")}`}
        tabIndex={0} aria-keyshortcuts="Control+Z Control+Shift+Z" data-testid="signature-pad"
        className="mt-3 w-full max-w-[600px] aspect-[3/1] rounded-2xl bg-white border-2 border-ink/15 touch-none cursor-crosshair focus-visible:outline focus-visible:outline-3 focus-visible:outline-heart"
        {...pad.handlers} />
      <div className="mt-2 flex items-center gap-2">
        <button type="button" className={btn} onClick={pad.undo} disabled={!pad.canUndo} aria-label={t("signUndo")} title={t("signUndo")} aria-keyshortcuts="Control+Z">
          <Undo2 className="size-4 rtl:-scale-x-100" aria-hidden />
        </button>
        <button type="button" className={btn} onClick={pad.redo} disabled={!pad.canRedo} aria-label={t("signRedo")} title={t("signRedo")} aria-keyshortcuts="Control+Shift+Z">
          <Redo2 className="size-4 rtl:-scale-x-100" aria-hidden />
        </button>
        <button type="button" onClick={pad.clear} disabled={!pad.drawn} className="ms-2 font-semibold underline underline-offset-4 disabled:opacity-40">{t("signClear")}</button>
      </div>
    </section>
  );
}
