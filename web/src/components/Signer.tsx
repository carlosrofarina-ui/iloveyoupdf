"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  CalendarDays, Copy, Download, FileUp, ImagePlus, Loader2, PenLine, RotateCcw, RotateCw, Trash2, Type, ZoomIn, ZoomOut, X,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { clampPlacement, parsePages, resizeFromCorner, signedName, viewSize, type PageGeom, type Placement } from "@/lib/sign/geometry";
import { imageToPdf, stampPdf, type Stamp } from "@/lib/sign/pdf";
import {
  canvasAsset, dataUrlBytes, imageAsset, imageBytesForPdf, loadSaved, openPdf, storeSaved, textAsset, trimCanvas, type Asset,
} from "@/lib/sign/browser";
import { HAND_FONTS } from "@/lib/sign/fonts";
import { takeHandoff } from "@/lib/handoff";

interface Obj extends Placement { id: number; page: number; asset: Asset }
type Tab = "draw" | "type" | "image";

const ACCEPT = "application/pdf,.pdf,image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const COLORS = ["#1b2539", "#1d4ed8", "#000000", "#d81f37"];
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
let seq = 0;

export default function Signer() {
  const t = useTranslations("sign");
  const locale = useLocale();
  const [name, setName] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [geoms, setGeoms] = useState<PageGeom[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [cur, setCur] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [objs, setObjs] = useState<Obj[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [saved, setSaved] = useState<Asset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { setSaved(loadSaved()); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const open = useCallback(async (file: File) => {
    setError(null); setLoading(true); setResult(null); setObjs([]); setSel(null); setCur(0);
    try {
      let data: Uint8Array;
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) data = new Uint8Array(await file.arrayBuffer());
      else if (file.type.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(file.name)) {
        const img = await imageBytesForPdf(file);
        data = await imageToPdf(img.bytes, img.mime);
      } else throw new Error("type");
      const { doc: d, geoms: g } = await openPdf(data);
      setBytes(data); setDoc(d); setGeoms(g); setName(file.name); setThumbs([]);
    } catch {
      setError(t("badFile", { name: file.name }));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) void open(handed[0]);
  }, [open]);

  // thumbnails, rendered once per document
  useEffect(() => {
    if (!doc) return;
    let stop = false;
    (async () => {
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages && !stop; i++) {
        const p = await doc.getPage(i);
        const vp = p.getViewport({ scale: 1 });
        const v = p.getViewport({ scale: 140 / vp.width });
        const c = document.createElement("canvas");
        c.width = Math.ceil(v.width); c.height = Math.ceil(v.height);
        await p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: v }).promise;
        out.push(c.toDataURL("image/jpeg", 0.7));
        if (!stop) setThumbs([...out]);
      }
    })();
    return () => { stop = true; };
  }, [doc]);

  const pageCount = geoms.length;
  const selected = objs.find((o) => o.id === sel) ?? null;
  const update = (id: number, f: (o: Obj) => Placement) => setObjs((list) => list.map((o) => (o.id === id ? { ...o, ...clampPlacement(f(o)) } : o)));
  const remove = (id: number) => { setObjs((l) => l.filter((o) => o.id !== id)); setSel(null); setNotice(t("removed")); };

  const place = (asset: Asset) => {
    const g = geoms[cur];
    if (!g) return;
    const s = viewSize(g);
    const w = asset.kind === "text" ? Math.min(0.9, (asset.w * 14) / 96 / s.width) : 0.3;
    const h = (w * s.width * asset.h) / asset.w / s.height;
    const o: Obj = { id: ++seq, page: cur, asset, x: 0.5 - w / 2, y: Math.min(0.7, 1 - h - 0.05), w, h, angle: 0 };
    setObjs((l) => [...l, o]);
    setSel(o.id);
    setResult(null);
    setNotice(t("placed", { n: cur + 1 }));
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-obj="${o.id}"]`)?.focus());
  };

  const useSignature = (asset: Asset, keep: boolean) => {
    if (keep) {
      const next = [asset, ...saved.filter((a) => a.url !== asset.url)].slice(0, 6);
      setSaved(next); storeSaved(next);
    }
    place(asset);
  };

  const copyTo = (o: Obj, pages: number[]) => {
    const add = pages.filter((p) => p !== o.page && p < pageCount).map((page) => ({ ...o, id: ++seq, page }));
    setObjs((l) => [...l, ...add]);
    setNotice(t("copied", { count: add.length }));
  };

  const generate = async () => {
    if (!bytes) return;
    if (!objs.length) return setError(t("nothing"));
    setError(null); setBusy(true);
    try {
      const cache = new Map<string, Uint8Array>();
      const stamps: Stamp[] = objs.map((o) => {
        let b = cache.get(o.asset.url);
        if (!b) { b = dataUrlBytes(o.asset.url); cache.set(o.asset.url, b); }
        return { page: o.page, x: o.x, y: o.y, w: o.w, h: o.h, angle: o.angle, bytes: b, mime: "image/png" };
      });
      const out = await stampPdf(bytes, stamps);
      setResult({ url: URL.createObjectURL(new Blob([out as Uint8Array<ArrayBuffer>], { type: "application/pdf" })), name: signedName(name) });
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setDoc(null); setBytes(null); setGeoms([]); setObjs([]); setResult(null); setThumbs([]); setError(null); };

  if (!doc) {
    return (
      <div className="mt-10">
        <DropZone onFile={open} loading={loading} input={input} />
        {error && <Alert>{error}</Alert>}
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
      </div>
    );
  }

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <p className="sr-only" aria-live="polite">{notice}</p>
      <section aria-label={t("document")} className="min-w-0 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-blush/70 dark:bg-night-2 px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-medium" title={name}>{name}</span>
          <span className="hidden sm:inline text-sm tabular-nums text-ink/70 dark:text-white/65">{t("pageOf", { n: cur + 1, total: pageCount })}</span>
          <Icon label={t("zoomOut")} disabled={zoom <= ZOOMS[0]} onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])}><ZoomOut className="size-4" /></Icon>
          <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
          <Icon label={t("zoomIn")} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])}><ZoomIn className="size-4" /></Icon>
          <button type="button" onClick={reset} className="ml-1 rounded-full px-3 py-1.5 text-sm font-semibold hover:bg-white dark:hover:bg-night">{t("other")}</button>
        </div>

        <div className="flex flex-col-reverse gap-3 md:flex-row">
          <nav aria-label={t("pages")} className="md:w-24 shrink-0">
            <ol className="flex md:flex-col gap-2 overflow-x-auto md:overflow-y-auto md:max-h-[75vh] pb-1">
              {geoms.map((g, i) => (
                <li key={i} className="shrink-0">
                  <button type="button" onClick={() => { setCur(i); setSel(null); }} aria-current={i === cur ? "page" : undefined}
                    aria-label={t("goPage", { n: i + 1 })}
                    className={`relative block w-16 md:w-full rounded-lg border-2 overflow-hidden bg-white ${i === cur ? "border-heart" : "border-ink/10 dark:border-white/15"}`}>
                    {thumbs[i]
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={thumbs[i]} alt="" className="w-full" />
                      : <span className="block w-full" style={{ aspectRatio: `${viewSize(g).width} / ${viewSize(g).height}` }} />}
                    <span className="absolute bottom-0 inset-x-0 bg-ink/75 text-white text-xs text-center tabular-nums">
                      {i + 1}{objs.some((o) => o.page === i) ? " •" : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <PageView doc={doc} geom={geoms[cur]} index={cur} zoom={zoom} objs={objs.filter((o) => o.page === cur)} sel={sel}
            onSelect={setSel} onChange={update} onRemove={remove} onDuplicate={(o) => copyTo(o, [...Array(pageCount).keys()])} t={t} />
        </div>
      </section>

      <aside className="flex flex-col gap-6">
        <Creator t={t} onUse={useSignature} />

        {saved.length > 0 && (
          <section aria-labelledby="saved-h">
            <h2 id="saved-h" className="font-display text-lg font-semibold">{t("saved")}</h2>
            <ul className="mt-2 grid grid-cols-2 gap-2">
              {saved.map((a, i) => (
                <li key={a.id} className="relative rounded-xl border-2 border-ink/10 dark:border-white/15 bg-white p-2">
                  <button type="button" onClick={() => place(a)} className="block w-full" aria-label={t("useSaved", { n: i + 1 })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.url} alt="" className="h-12 w-full object-contain" />
                  </button>
                  <button type="button" aria-label={t("forget", { n: i + 1 })} title={t("forget", { n: i + 1 })}
                    onClick={() => { const next = saved.filter((s) => s.id !== a.id); setSaved(next); storeSaved(next); }}
                    className="absolute -top-2 -right-2 size-6 grid place-items-center rounded-full bg-ink text-white dark:bg-white dark:text-ink">
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <TextAdder t={t} locale={locale} onAdd={place} />

        {selected && (
          <ObjectPanel key={selected.id} t={t} obj={selected} pageCount={pageCount}
            onRotate={(d) => update(selected.id, (o) => ({ ...o, angle: (o.angle + d + 360) % 360 }))}
            onCopy={(pages) => copyTo(selected, pages)} onRemove={() => remove(selected.id)} />
        )}

        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink/70 dark:text-white/65">{t("count", { count: objs.length })}</p>
          <button type="button" onClick={generate} disabled={busy}
            className="inline-flex items-center justify-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-70">
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />} {t("generate")}
          </button>
          {error && <Alert>{error}</Alert>}
          <div aria-live="polite">
            {result && (
              <a href={result.url} download={result.name}
                className="inline-flex w-full items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                <Download className="size-5 shrink-0" aria-hidden /> {t("download", { file: result.name })}
              </a>
            )}
          </div>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
        </div>
      </aside>
    </div>
  );
}

type T = ReturnType<typeof useTranslations<"sign">>;

function Alert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-3 rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{children}</p>;
}

function Icon({ label, onClick, disabled, children, className = "" }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`size-9 grid place-items-center rounded-full hover:bg-white dark:hover:bg-night disabled:opacity-30 ${className}`}>
      {children}
    </button>
  );
}

function DropZone({ onFile, loading, input }: { onFile: (f: File) => void; loading: boolean; input: React.RefObject<HTMLInputElement | null> }) {
  const t = useTranslations("sign");
  const [over, setOver] = useState(false);
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className={`rounded-[24px] border-2 border-dashed px-6 py-12 text-center transition-colors ${over ? "border-heart bg-blush dark:bg-night-2" : "border-ink/25 dark:border-white/25"}`}>
      {loading ? <Loader2 className="mx-auto size-10 animate-spin text-heart" aria-hidden /> : <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />}
      <p className="mt-3 font-display text-2xl font-semibold">{t("drop")}</p>
      <button type="button" onClick={() => input.current?.click()} disabled={loading}
        className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">{t("choose")}</button>
      <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("accepted")}</p>
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </div>
  );
}

/** One page rendered by pdf.js with the placed objects on top. */
function PageView({ doc, geom, index, zoom, objs, sel, onSelect, onChange, onRemove, onDuplicate, t }: {
  doc: PDFDocumentProxy; geom: PageGeom; index: number; zoom: number; objs: Obj[]; sel: number | null;
  onSelect: (id: number | null) => void; onChange: (id: number, f: (o: Obj) => Placement) => void; onRemove: (id: number) => void;
  onDuplicate: (o: Obj) => void; t: T;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState(0);
  const [rendering, setRendering] = useState(true);
  const s = viewSize(geom);

  useEffect(() => {
    const el = outer.current!;
    const ro = new ResizeObserver(() => setFit(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // fit the page width (and at most 85% of the viewport height for landscape screens), then zoom
  const base = fit ? Math.min(fit, (typeof window !== "undefined" ? window.innerHeight * 0.85 : 900) * (s.width / s.height)) : 0;
  const cssW = Math.round(base * zoom), cssH = Math.round((cssW * s.height) / s.width);

  useEffect(() => {
    if (!cssW || !canvas.current) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let dead = false;
    setRendering(true);
    (async () => {
      const p = await doc.getPage(index + 1);
      if (dead) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = p.getViewport({ scale: (cssW / s.width) * dpr });
      const c = canvas.current!;
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      task = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      try { await task.promise; if (!dead) setRendering(false); } catch { /* cancelled */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, index, cssW, s.width]);

  return (
    <div ref={outer} className="min-w-0 flex-1 overflow-auto rounded-2xl bg-ink/5 dark:bg-white/5 p-3 max-h-[80vh]"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
      <div ref={sheet} data-testid="page" className="relative mx-auto bg-white shadow-[0_6px_24px_-10px_rgba(27,37,57,0.45)] select-none touch-none"
        style={{ width: cssW, height: cssH }}
        onPointerDown={(e) => { if (e.target === e.currentTarget || e.target === canvas.current) onSelect(null); }}>
        <canvas ref={canvas} className="absolute inset-0 size-full" aria-hidden />
        {rendering && <Loader2 className="absolute inset-0 m-auto size-8 animate-spin text-heart" aria-hidden />}
        {objs.map((o, i) => (
          <Placed key={o.id} o={o} n={i + 1} active={o.id === sel} sheet={sheet} ratio={s.width / s.height} t={t}
            onSelect={() => onSelect(o.id)} onChange={(f) => onChange(o.id, f)} onRemove={() => onRemove(o.id)} onDuplicate={() => onDuplicate(o)} />
        ))}
      </div>
    </div>
  );
}

function Placed({ o, n, active, sheet, ratio, t, onSelect, onChange, onRemove, onDuplicate }: {
  o: Obj; n: number; active: boolean; sheet: React.RefObject<HTMLDivElement | null>; ratio: number; t: T;
  onSelect: () => void; onChange: (f: (o: Obj) => Placement) => void; onRemove: () => void; onDuplicate: () => void;
}) {
  const drag = useRef<{ x: number; y: number; start: Placement; corner: number | null } | null>(null);
  const size = () => { const r = sheet.current!.getBoundingClientRect(); return { w: r.width, h: r.height }; };

  const down = (corner: number | null) => (e: RPointerEvent<HTMLElement>) => {
    e.stopPropagation(); e.preventDefault();
    onSelect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: { x: o.x, y: o.y, w: o.w, h: o.h, angle: o.angle }, corner };
  };
  const move = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const { w, h } = size();
    let dx = (e.clientX - d.x) / w, dy = (e.clientY - d.y) / h;
    if (d.corner === null) return onChange(() => ({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }));
    // handles turn with the object: express the motion in its own axes
    const a = (-d.start.angle * Math.PI) / 180;
    [dx, dy] = [(dx * w * Math.cos(a) - dy * h * Math.sin(a)) / w, (dx * w * Math.sin(a) + dy * h * Math.cos(a)) / h];
    onChange(() => resizeFromCorner(d.start, d.corner!, dx, dy, ratio));
  };
  const up = () => { drag.current = null; };

  const key = (e: RKeyboardEvent<HTMLDivElement>) => {
    const step = e.altKey ? 0.002 : 0.01;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) {
      e.preventDefault();
      const [ax, ay] = arrows[e.key];
      if (e.shiftKey) {
        const grow = ax + -ay; // right/up grow, left/down shrink
        onChange((c) => resizeFromCorner(c, 2, grow * 0.02, (grow * 0.02 * c.h) / c.w, ratio));
      } else onChange((c) => ({ ...c, x: c.x + ax * step, y: c.y + ay * step }));
    } else if (e.key === "+" || e.key === "=") { e.preventDefault(); onChange((c) => resizeFromCorner(c, 2, 0.02, 0.02 * c.h / c.w, ratio)); }
    else if (e.key === "-") { e.preventDefault(); onChange((c) => resizeFromCorner(c, 2, -0.02, -0.02 * c.h / c.w, ratio)); }
    else if (e.key === "r" || e.key === "R") { e.preventDefault(); onChange((c) => ({ ...c, angle: (c.angle + (e.shiftKey ? 345 : 15)) % 360 })); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onRemove(); }
    else if (e.key === "d" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onDuplicate(); }
  };

  const label = o.asset.kind === "text" ? t("objText", { n }) : t("objSig", { n });
  return (
    <div data-obj={o.id} data-testid="placed" tabIndex={0} role="group" aria-roledescription={t("object")}
      aria-label={`${label}. ${t("keys")}`} onKeyDown={key} onFocus={onSelect}
      onPointerDown={down(null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className={`absolute cursor-move touch-none outline-none ${active ? "ring-2 ring-heart ring-offset-1" : "hover:ring-1 hover:ring-heart/60"} focus-visible:ring-4`}
      style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, height: `${o.h * 100}%`, transform: `rotate(${o.angle}deg)` }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={o.asset.url} alt="" draggable={false} className="pointer-events-none size-full" />
      {active && [0, 1, 2, 3].map((c) => (
        <span key={c} data-testid={`handle-${c}`} aria-hidden onPointerDown={down(c)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className={`absolute size-5 -m-2.5 rounded-full border-2 border-white bg-heart shadow touch-none
            ${c === 0 ? "left-0 top-0 cursor-nwse-resize" : c === 1 ? "left-full top-0 cursor-nesw-resize" : c === 2 ? "left-full top-full cursor-nwse-resize" : "left-0 top-full cursor-nesw-resize"}`} />
      ))}
    </div>
  );
}

/** Draw / type / upload a signature. */
function Creator({ t, onUse }: { t: T; onUse: (a: Asset, keep: boolean) => void }) {
  const [tab, setTab] = useState<Tab>("draw");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(4);
  const [typed, setTyped] = useState("");
  const [font, setFont] = useState<string>(HAND_FONTS[0].id);
  const [file, setFile] = useState<File | null>(null);
  const [noWhite, setNoWhite] = useState(true);
  const [keep, setKeep] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const pad = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const drawn = useRef(false);

  const pt = (e: RPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  const stroke = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const ctx = e.currentTarget.getContext("2d")!;
    const p = pt(e);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p; drawn.current = true;
  };
  const clear = () => { const c = pad.current; if (c) { c.getContext("2d")!.clearRect(0, 0, c.width, c.height); drawn.current = false; } };

  const use = async () => {
    setErr(null);
    try {
      if (tab === "draw") {
        const c = pad.current && drawn.current ? trimCanvas(pad.current) : null;
        if (!c) return setErr(t("emptyDraw"));
        onUse(canvasAsset(c), keep); clear();
      } else if (tab === "type") {
        if (!typed.trim()) return setErr(t("emptyType"));
        const f = HAND_FONTS.find((x) => x.id === font)!;
        onUse(await textAsset(typed.trim(), f.family, color, f.weight), keep);
      } else {
        if (!file) return setErr(t("emptyImage"));
        onUse(await imageAsset(file, noWhite), keep);
      }
    } catch {
      setErr(t("badImage"));
    }
  };

  const tabs: { id: Tab; icon: React.ReactNode }[] = [
    { id: "draw", icon: <PenLine className="size-4" aria-hidden /> },
    { id: "type", icon: <Type className="size-4" aria-hidden /> },
    { id: "image", icon: <ImagePlus className="size-4" aria-hidden /> },
  ];
  return (
    <section aria-labelledby="create-h" className="rounded-[20px] border-2 border-ink/10 dark:border-white/15 p-4">
      <h2 id="create-h" className="font-display text-lg font-semibold">{t("create")}</h2>
      <div role="tablist" aria-label={t("create")} className="mt-3 grid grid-cols-3 gap-1 rounded-full bg-blush/70 dark:bg-night-2 p-1">
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" id={`tab-${x.id}`} aria-selected={tab === x.id} aria-controls={`panel-${x.id}`}
            onClick={() => { setTab(x.id); setErr(null); }}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full px-2 py-2 text-sm font-semibold ${tab === x.id ? "bg-white text-ink shadow dark:bg-night dark:text-white" : ""}`}>
            {x.icon}{t(`tabs.${x.id}`)}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-4 flex flex-col gap-3">
        {tab === "draw" && (
          <>
            <canvas ref={pad} width={600} height={220} role="img" aria-label={t("padLabel")} data-testid="pad"
              className="w-full aspect-[60/22] rounded-xl bg-white border-2 border-ink/15 touch-none cursor-crosshair"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = pt(e); }}
              onPointerMove={stroke} onPointerUp={() => (last.current = null)} onPointerCancel={() => (last.current = null)} />
            <label className="text-sm font-medium flex items-center gap-3">{t("thickness")}
              <input type="range" min={2} max={12} value={width} onChange={(e) => setWidth(+e.target.value)} className="flex-1 accent-heart" />
            </label>
          </>
        )}
        {tab === "type" && (
          <>
            <label className="text-sm font-medium" htmlFor="sig-name">{t("yourName")}</label>
            <input id="sig-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="name"
              className="h-11 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 outline-none focus:border-heart" />
            <fieldset className="grid gap-2">
              <legend className="text-sm font-medium mb-1">{t("font")}</legend>
              {HAND_FONTS.map((f) => (
                <label key={f.id} className={`cursor-pointer rounded-xl border-2 px-3 py-1.5 bg-white text-2xl truncate has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${font === f.id ? "border-heart" : "border-ink/10"}`}
                  style={{ fontFamily: f.family, fontWeight: f.weight, color }}>
                  <input type="radio" name="sig-font" className="sr-only" checked={font === f.id} onChange={() => setFont(f.id)} aria-label={f.label} />
                  {typed.trim() || f.label}
                </label>
              ))}
            </fieldset>
          </>
        )}
        {tab === "image" && (
          <>
            <label className="text-sm font-medium" htmlFor="sig-img">{t("imageFile")}</label>
            <input id="sig-img" type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-4 file:py-2 file:font-semibold file:text-white dark:file:bg-white dark:file:text-ink" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={noWhite} onChange={(e) => setNoWhite(e.target.checked)} className="size-4 accent-heart" />{t("removeWhite")}</label>
          </>
        )}
        {tab !== "image" && (
          <fieldset className="flex items-center gap-2">
            <legend className="sr-only">{t("color")}</legend>
            <span aria-hidden className="text-sm font-medium mr-1">{t("color")}</span>
            {COLORS.map((c) => (
              <label key={c} className={`size-8 rounded-full cursor-pointer border-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${color === c ? "border-heart ring-2 ring-heart/40" : "border-white dark:border-night"}`} style={{ background: c }}>
                <input type="radio" name="sig-color" className="sr-only" checked={color === c} onChange={() => setColor(c)} aria-label={t(`colors.${c.slice(1)}`)} />
              </label>
            ))}
            {tab === "draw" && <button type="button" onClick={clear} className="ml-auto text-sm font-semibold underline underline-offset-4">{t("clear")}</button>}
          </fieldset>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="size-4 accent-heart" />{t("keep")}</label>
        {err && <p role="alert" className="text-sm font-medium text-heart-deep dark:text-coral">{err}</p>}
        <button type="button" onClick={use} className="rounded-full bg-ink text-white dark:bg-white dark:text-ink px-5 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">
          {t("place")}
        </button>
      </div>
    </section>
  );
}

function TextAdder({ t, locale, onAdd }: { t: T; locale: string; onAdd: (a: Asset) => void }) {
  const [text, setText] = useState("");
  const add = async (s: string) => { if (s.trim()) onAdd(await textAsset(s.trim(), "Helvetica, Arial, sans-serif", "#1b2539", 400, "text")); };
  return (
    <section aria-labelledby="text-h" className="flex flex-col gap-2">
      <h2 id="text-h" className="font-display text-lg font-semibold">{t("textTitle")}</h2>
      <div className="flex gap-2">
        <label htmlFor="free-text" className="sr-only">{t("textLabel")}</label>
        <input id="free-text" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("textLabel")}
          onKeyDown={(e) => { if (e.key === "Enter") { void add(text); setText(""); } }}
          className="min-w-0 flex-1 h-11 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 outline-none focus:border-heart" />
        <button type="button" onClick={() => { void add(text); setText(""); }} className="rounded-full border-2 border-ink/15 dark:border-white/20 px-4 font-semibold hover:border-heart">
          {t("addText")}
        </button>
      </div>
      <button type="button" onClick={() => add(new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date()))}
        className="self-start inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 font-semibold hover:border-heart">
        <CalendarDays className="size-4" aria-hidden /> {t("addDate")}
      </button>
    </section>
  );
}

function ObjectPanel({ t, obj, pageCount, onRotate, onCopy, onRemove }: {
  t: T; obj: Obj; pageCount: number; onRotate: (d: number) => void; onCopy: (pages: number[]) => void; onRemove: () => void;
}) {
  const [spec, setSpec] = useState("");
  return (
    <section aria-labelledby="obj-h" className="rounded-[20px] bg-blush/70 dark:bg-night-2 p-4 flex flex-col gap-3">
      <h2 id="obj-h" className="font-display text-lg font-semibold">{t("selected", { n: obj.page + 1 })}</h2>
      <p className="text-sm text-ink/70 dark:text-white/65">{t("hint")}</p>
      <div className="flex flex-wrap items-center gap-1">
        <Icon label={t("rotateLeft")} onClick={() => onRotate(-15)}><RotateCcw className="size-4" /></Icon>
        <span className="w-12 text-center text-sm tabular-nums">{Math.round(obj.angle)}°</span>
        <Icon label={t("rotateRight")} onClick={() => onRotate(15)}><RotateCw className="size-4" /></Icon>
        <span className="flex-1" />
        <Icon label={t("remove")} onClick={onRemove}><Trash2 className="size-4" /></Icon>
      </div>
      {pageCount > 1 && (
        <>
          <button type="button" onClick={() => onCopy([...Array(pageCount).keys()])}
            className="inline-flex items-center gap-2 self-start rounded-full bg-white dark:bg-night px-4 py-2 font-semibold">
            <Copy className="size-4" aria-hidden /> {t("allPages")}
          </button>
          <div className="flex gap-2">
            <label htmlFor="copy-pages" className="sr-only">{t("choosePages")}</label>
            <input id="copy-pages" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder={t("pagesPlaceholder")} inputMode="numeric"
              className="min-w-0 flex-1 h-10 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-white dark:bg-night px-3 outline-none focus:border-heart" />
            <button type="button" onClick={() => { onCopy(parsePages(spec, pageCount)); setSpec(""); }}
              className="rounded-full bg-white dark:bg-night px-4 font-semibold">{t("copyTo")}</button>
          </div>
        </>
      )}
    </section>
  );
}
