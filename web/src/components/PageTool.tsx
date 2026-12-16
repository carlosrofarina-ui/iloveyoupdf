"use client";
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useTranslations } from "next-intl";
import { Check, Download, FileUp, Loader2, RotateCcw } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfjs } from "@/lib/sign/browser";
import { formatRanges, parseRanges } from "@/lib/pages/select";
import { takeHandoff } from "@/lib/handoff";
import { ThumbQueue } from "@/lib/pages/thumb-queue";
import { PhoneRelay } from "./PhoneRelay";

type Mode = "single" | "each";
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

/** Remove or extract pages: thumbnails rendered with pdf.js, picked by click or by range text. */
export default function PageTool({ toolId }: { toolId: "remove-pages" | "extract-pages" }) {
  const t = useTranslations();
  const remove = toolId === "remove-pages";
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [thumbs, setThumbs] = useState<(string | null)[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [textBad, setTextBad] = useState(false);
  const [mode, setMode] = useState<Mode>("single");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const total = thumbs.length;

  const open = useCallback(async (f: File) => {
    setError(null); setResult(null); setSelected([]); setText(""); setThumbs([]); queue.current.clear();
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setError(t("errors.wrong_type", { name: f.name }));
    const data = new Uint8Array(await f.arrayBuffer());
    try {
      const pdfjs = await loadPdfjs();
      await docRef.current?.loadingTask.destroy();
      const doc = await pdfjs.getDocument({ data: data.slice() }).promise;
      docRef.current = doc;
      setFile(f); setBytes(data);
      setThumbs(Array(doc.numPages).fill(null));
      // thumbnails are drawn on demand, when their cell scrolls near the viewport (see Thumb)
    } catch {
      setFile(null); setBytes(null); setThumbs([]);
      setError(t("pagePick.badPdf"));
    }
  }, [t]);

  // warm pdf.js and pdf-lib at the first sign of intent (pointer, key, drag), not on load: keeps first load light
  useEffect(() => {
    const evs = ["pointerdown", "pointermove", "keydown", "dragenter", "touchstart"] as const;
    const warm = () => { evs.forEach((e) => removeEventListener(e, warm)); loadPdfjs(); import("@/lib/pages/pdf"); };
    evs.forEach((e) => addEventListener(e, warm, { passive: true, once: true }));
    return () => evs.forEach((e) => removeEventListener(e, warm));
  }, []);

  /** Renders page i (0-based) into an object URL; called by each Thumb when it becomes visible. */
  // one page at a time, lowest visible page first: keeps each main-thread slice short (INP)
  const queue = useRef(new ThumbQueue());
  const pumping = useRef(false);
  const pump = async () => {
    if (pumping.current) return;
    pumping.current = true;
    try {
      for (let i = queue.current.next(); i !== undefined; i = queue.current.next()) await drawNow(i).catch(() => {});
    } finally { pumping.current = false; }
  };
  const want = useCallback((i: number, on: boolean) => { queue.current.want(i, on); if (on) pump(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const drawNow = async (i: number) => {
    const doc = docRef.current;
    if (!doc) return;
    const page = await doc.getPage(i + 1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 220 / Math.max(vp1.width, vp1.height) * Math.min(window.devicePixelRatio || 1, 1.5) });
    const c = document.createElement("canvas");
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp }).promise;
    page.cleanup();
    if (docRef.current !== doc) return;
    // toDataURL, not toBlob: Chrome encodes toBlob in main-thread idle slots, which a busy grid starves
    const url = c.toDataURL("image/jpeg", 0.75);
    setThumbs((cur) => { const next = cur.slice(); next[i] = url; return next; });
  };


  useEffect(() => {
    const handed = takeHandoff();
    if (handed[0]) open(handed[0]);
    return () => { docRef.current?.loadingTask.destroy(); };
  }, [open]);

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const choose = useCallback((next: number[]) => { setSelected(next); setText(formatRanges(next)); setTextBad(false); setResult(null); }, []);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // stable identity so memoised Thumbs do not all re-render on every click
  const toggle = useCallback((i: number) => {
    const cur = selectedRef.current;
    choose(cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b));
  }, [choose]);
  const typed = (v: string) => {
    setText(v); setResult(null);
    const p = parseRanges(v, total);
    setTextBad(p === null);
    if (p) setSelected(p);
  };

  const run = async () => {
    if (!bytes || !file) return;
    setError(null);
    if (!selected.length) return setError(t("pagePick.noneSelected"));
    if (remove && selected.length === total) return setError(t("pagePick.cantRemoveAll"));
    setBusy(true);
    try {
      const base = baseName(file.name);
      const { extractPages, removePages } = await import("@/lib/pages/pdf");
      const out = remove
        ? { name: `${base}-removed.pdf`, type: "application/pdf", data: await removePages(bytes, selected) }
        : await extractPages(bytes, selected, mode, base);
      setResult({ url: URL.createObjectURL(new Blob([out.data as Uint8Array<ArrayBuffer>], { type: out.type })), name: out.name });
    } catch {
      setError(t("pagePick.badPdf"));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { queue.current.clear(); docRef.current?.loadingTask.destroy(); docRef.current = null; setFile(null); setBytes(null); setThumbs([]); setSelected([]); setText(""); setResult(null); setError(null); };
  const chip = "rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold hover:border-heart hover:text-heart-deep dark:hover:text-coral";

  return (
    <div className="mt-10 flex flex-col gap-8 pb-16">
      {!file && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) open(e.dataTransfer.files[0]); }}
          className={`glass rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-[colors,transform] ${over ? "border-heart bg-blush dark:bg-night-2 scale-[1.01]" : "border-ink/25 dark:border-white/25"}`}>
          <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
          <p className="mt-3 font-display text-2xl font-semibold">{t("tool.drop", { what: t("tool.dropOne") })}</p>
          <button type="button" onClick={() => input.current?.click()}
            className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">{t("tool.choose")}</button>
          <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
          <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
            onChange={(e) => { if (e.target.files?.[0]) open(e.target.files[0]); e.target.value = ""; }} />
          <div className="flex justify-center"><PhoneRelay onFiles={(fs) => { const pdf = fs.find((f) => /pdf$/i.test(f.type)); if (pdf) open(pdf); }} /></div>
        </div>
      )}

      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}

      {file && (
        <>
          <section aria-labelledby="pg-h" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-x-6 gap-y-3 justify-between">
              <div className="min-w-0">
                <h2 id="pg-h" className="font-display text-xl font-semibold">{remove ? t("pagePick.pickRemove") : t("pagePick.pickExtract")}</h2>
                <p className="text-sm text-ink/70 dark:text-white/65 truncate">{file.name} · {t("pagePick.count", { count: total })}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={chip} onClick={() => choose(Array.from({ length: total }, (_, i) => i))}>{t("pagePick.all")}</button>
                <button type="button" className={chip} onClick={() => choose([])}>{t("pagePick.none")}</button>
                <button type="button" className={chip} onClick={() => choose(Array.from({ length: total }, (_, i) => i).filter((i) => !selected.includes(i)))}>{t("pagePick.invert")}</button>
              </div>
            </div>
            <div>
              <label htmlFor="pg-range" className="font-medium">{t("pagePick.range")}</label>
              <input id="pg-range" value={text} onChange={(e) => typed(e.target.value)} placeholder="1,3-5" inputMode="numeric" dir="ltr"
                aria-invalid={textBad} aria-describedby="pg-range-h"
                className={`mt-1 w-full sm:w-80 h-12 rounded-xl border-2 bg-transparent px-3 text-base dark:bg-night outline-none ${textBad ? "border-heart-deep" : "border-ink/15 dark:border-white/20 focus:border-heart"}`} />
              <p id="pg-range-h" className={`mt-1 text-sm ${textBad ? "text-heart-deep dark:text-coral font-medium" : "text-ink/65 dark:text-white/60"}`}>
                {textBad ? t("pagePick.rangeBad", { total }) : t("pagePick.rangeHint", { total })}
              </p>
            </div>
            <ol className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-4" data-testid="page-grid">
              {thumbs.map((src, i) => (
                <Thumb key={i} i={i} src={src} on={selected.includes(i)} remove={remove} label={t("pagePick.page", { n: i + 1 })} onToggle={toggle} want={want} />
              ))}
            </ol>
          </section>

          {!remove && (
            <fieldset>
              <legend className="font-display text-xl font-semibold mb-3">{t("fields.extractMode.label")}</legend>
              <div className="flex flex-wrap gap-2">
                {(["single", "each"] as const).map((m) => (
                  <label key={m} className={`cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${mode === m ? "border-heart bg-heart text-white" : "border-ink/15 dark:border-white/20 hover:border-heart"}`}>
                    <input type="radio" name="extractMode" className="sr-only" checked={mode === m} onChange={() => { setMode(m); setResult(null); }} />
                    {t(`fields.extractMode.${m}`)}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="flex flex-wrap items-center gap-4" aria-live="polite">
            {result ? (
              <>
                <a href={result.url} download={result.name} className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                  <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: result.name })}
                </a>
                <button type="button" onClick={reset} className="inline-flex items-center gap-2 font-semibold underline underline-offset-4"><RotateCcw className="size-4" aria-hidden /> {t("tool.again")}</button>
              </>
            ) : (
              <button type="button" onClick={run} disabled={busy}
                className="btn-glow inline-flex items-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-70">
                {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
                {remove ? t("pagePick.runRemove", { count: selected.length }) : t("pagePick.runExtract", { count: selected.length })}
              </button>
            )}
          </div>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
        </>
      )}
    </div>
  );
}

/** One page cell: asks for its thumbnail while it is near the viewport; memoised so a selection change re-renders only the cells it touches. */
const Thumb = memo(function Thumb({ i, src, on, remove, label, onToggle, want }: {
  i: number; src: string | null; on: boolean; remove: boolean; label: string; onToggle: (i: number) => void; want: (i: number, on: boolean) => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || src) return;
    const io = new IntersectionObserver(([e]) => want(i, e.isIntersecting), { rootMargin: "200px 0px" });
    io.observe(el);
    return () => { io.disconnect(); want(i, false); };
  }, [i, src, want]);
  return (
    <li ref={ref} style={{ "--d": `${Math.min(i, 20) * 25}ms` } as CSSProperties} className="reveal-in [animation-delay:var(--d)]">
      <button type="button" onClick={() => onToggle(i)} aria-pressed={on} aria-label={label}
        className={`group relative w-full rounded-2xl p-2 transition-[transform,box-shadow,background-color] hover:-translate-y-0.5 ${on
          ? remove ? "bg-heart/15 ring-2 ring-heart" : "bg-blush dark:bg-night-2 ring-2 ring-heart"
          : "bg-white/70 dark:bg-night-2/60 ring-1 ring-ink/10 dark:ring-white/15 hover:ring-heart/60"}`}>
        <span className="relative block aspect-[3/4] overflow-hidden rounded-lg bg-white shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt="" decoding="async" className={`size-full object-contain transition-opacity ${on && remove ? "opacity-35" : ""}`} />
            : <Loader2 className="absolute inset-0 m-auto size-5 animate-spin text-heart/60" aria-hidden />}
          {on && remove && <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="h-1 w-3/4 rotate-[-30deg] rounded-full bg-heart" /></span>}
        </span>
        <span className="mt-2 flex items-center justify-between text-sm font-semibold tabular-nums">
          {i + 1}
          <span className={`size-5 grid place-items-center rounded-full ${on ? "bg-heart text-white" : "border-2 border-ink/20 dark:border-white/25"}`} aria-hidden>
            {on && <Check className="size-3.5" strokeWidth={3} />}
          </span>
        </span>
      </button>
    </li>
  );
});
