"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowUpRight, Circle, Download, FileUp, Highlighter, ImagePlus, Loader2, Minus, MousePointer2, PenTool, Redo2, Square,
  Strikethrough, Trash2, Type, Underline, Undo2, ZoomIn, ZoomOut, ClipboardList,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { viewSize, type PageGeom } from "@/lib/sign/geometry";
import { imageBytesForPdf, loadImage, openPdf } from "@/lib/sign/browser";
import { applyEdits, readFields, ASCENT } from "@/lib/edit/pdf";
import {
  CSS_FONT, FONTS, LINE_HEIGHT, amend, boxFromDrag, commit, editedName, history, inkBox, moveBox, redo, resizeBox, settle, undo, winAnsiSafe,
  type EditObj, type FieldValue, type FontId, type FormField, type History, type Kind, type MarkKind, type ShapeKind, type TextObj,
} from "@/lib/edit/model";
import { takeHandoff } from "@/lib/handoff";

type ToolId = "select" | "text" | "image" | "ink" | ShapeKind | MarkKind;
const TOOLBAR: { id: ToolId; icon: typeof Type }[] = [
  { id: "select", icon: MousePointer2 }, { id: "text", icon: Type }, { id: "image", icon: ImagePlus },
  { id: "rect", icon: Square }, { id: "ellipse", icon: Circle }, { id: "line", icon: Minus }, { id: "arrow", icon: ArrowUpRight },
  { id: "ink", icon: PenTool }, { id: "highlight", icon: Highlighter }, { id: "underline", icon: Underline }, { id: "strike", icon: Strikethrough },
];
const COLORS = ["#1b2539", "#000000", "#ff2d46", "#1d4ed8", "#15803d", "#ffe14d"];
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2];
interface Style { color: string; fill: string | null; width: number; font: FontId; size: number; bold: boolean }
let seq = 0;

/** Text box size (page fractions) measured with the same font the PDF uses. */
function measure(o: Pick<TextObj, "text" | "font" | "bold" | "size">, g: PageGeom) {
  const s = viewSize(g);
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = `${o.bold ? 700 : 400} ${o.size}px ${CSS_FONT[o.font]}`;
  const lines = o.text.split("\n");
  const w = Math.max(...lines.map((l) => ctx.measureText(l || " ").width)) + 2;
  return { w: w / s.width, h: (lines.length * o.size * LINE_HEIGHT) / s.height };
}

/** Text the standard PDF fonts can't encode (CJK, Arabic…) is rasterised at 4× its size. */
function textPng(o: TextObj, g: PageGeom): string {
  const s = viewSize(g), k = 4;
  const c = Object.assign(document.createElement("canvas"), { width: Math.ceil(o.w * s.width * k), height: Math.ceil(o.h * s.height * k) });
  const ctx = c.getContext("2d")!;
  ctx.scale(k, k);
  ctx.font = `${o.bold ? 700 : 400} ${o.size}px ${CSS_FONT[o.font]}`;
  ctx.fillStyle = o.color; ctx.textBaseline = "alphabetic";
  o.text.split("\n").forEach((l, i) => ctx.fillText(l, 1, o.size * ASCENT + i * o.size * LINE_HEIGHT));
  return c.toDataURL("image/png");
}

const toDataUrl = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(b); });

export default function PdfEditor() {
  const t = useTranslations("edit");
  const [name, setName] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [geoms, setGeoms] = useState<PageGeom[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [cur, setCur] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [h, setH] = useState<History<EditObj[]>>(history([]));
  const [sel, setSel] = useState<number | null>(null);
  const [tool, setTool] = useState<ToolId>("select");
  const [style, setStyle] = useState<Style>({ color: COLORS[0], fill: null, width: 2, font: "helvetica", size: 16, bold: false });
  const [fields, setFields] = useState<FormField[]>([]);
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [flatten, setFlatten] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [notice, setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const imgInput = useRef<HTMLInputElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const objs = h.present;
  const selected = objs.find((o) => o.id === sel) ?? null;

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const open = useCallback(async (file: File) => {
    setError(null); setLoading(true); setResult(null); setH(history([])); setSel(null); setCur(0);
    try {
      if (!(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) throw new Error("type");
      const data = new Uint8Array(await file.arrayBuffer());
      const { doc: d, geoms: g } = await openPdf(data);
      const f = await readFields(data).catch(() => []);
      setBytes(data); setDoc(d); setGeoms(g); setName(file.name); setThumbs([]); setFields(f); setValues({});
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

  useEffect(() => {
    if (!doc) return;
    let stop = false;
    (async () => {
      const out: string[] = [];
      for (let i = 1; i <= doc.numPages && !stop; i++) {
        const p = await doc.getPage(i);
        const v = p.getViewport({ scale: 140 / p.getViewport({ scale: 1 }).width });
        const c = Object.assign(document.createElement("canvas"), { width: Math.ceil(v.width), height: Math.ceil(v.height) });
        await p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: v }).promise;
        out.push(c.toDataURL("image/jpeg", 0.7));
        if (!stop) setThumbs([...out]);
      }
    })();
    return () => { stop = true; };
  }, [doc]);

  const change = (next: EditObj[]) => { setH((x) => commit(x, next)); setResult(null); };
  const patch = (id: number, f: (o: EditObj) => EditObj) => change(objs.map((o) => (o.id === id ? f(o) : o)));
  const remove = (id: number) => { change(objs.filter((o) => o.id !== id)); setSel(null); setNotice(t("removed")); };
  const add = (o: EditObj) => { change([...objs, o]); setSel(o.id); setNotice(t("added", { n: o.page + 1 })); };

  /** Style controls edit the selection, and become the defaults for new objects. */
  const restyle = (s: Partial<Style>) => {
    setStyle((x) => ({ ...x, ...s }));
    if (!selected) return;
    patch(selected.id, (o) => {
      const n = { ...o, ...(s.color && { color: s.color }) } as EditObj;
      if (n.kind === "text") {
        const tx = { ...n, ...(s.font && { font: s.font }), ...(s.size && { size: s.size }), ...(s.bold !== undefined && { bold: s.bold }) };
        return { ...tx, ...measure(tx, geoms[o.page]) };
      }
      if (n.kind === "rect" || n.kind === "ellipse") return { ...n, ...(s.fill !== undefined && { fill: s.fill }), ...(s.width && { width: s.width }) };
      if (n.kind === "line" || n.kind === "arrow" || n.kind === "ink") return { ...n, ...(s.width && { width: s.width }) };
      return n;
    });
  };
  const setText = (o: TextObj, text: string) => patch(o.id, () => ({ ...o, text, ...measure({ ...o, text }, geoms[o.page]) }));

  const create = (kind: Kind, box: { x: number; y: number; w: number; h: number; flip?: boolean }, extra: Partial<EditObj> = {}) => {
    const base = { id: ++seq, page: cur, x: box.x, y: box.y, w: box.w, h: box.h };
    let o: EditObj;
    if (kind === "text") {
      const tx: TextObj = { ...base, kind, text: t("newText"), font: style.font, bold: style.bold, size: style.size, color: style.color };
      o = { ...tx, ...measure(tx, geoms[cur]) };
    } else if (kind === "rect" || kind === "ellipse" || kind === "line" || kind === "arrow") o = { ...base, kind, color: style.color, fill: kind === "rect" || kind === "ellipse" ? style.fill : null, width: style.width, flip: !!box.flip };
    else if (kind === "highlight") o = { ...base, kind, color: "#ffe14d" };
    else if (kind === "underline" || kind === "strike") o = { ...base, kind, color: style.color === "#ffe14d" ? "#d81f37" : style.color };
    else if (kind === "ink") o = { ...base, kind, color: style.color, width: style.width, strokes: (extra as { strokes: [number, number][][] }).strokes };
    else o = { ...base, kind: "image", url: (extra as { url: string }).url };
    add(o);
    if (kind !== "ink" && kind !== "highlight" && kind !== "underline" && kind !== "strike") setTool("select");
    if (kind === "text") { setTool("select"); requestAnimationFrame(() => { textArea.current?.focus(); textArea.current?.select(); }); }
  };

  const addImage = async (file: File) => {
    const g = geoms[cur];
    if (!g) return;
    try {
      const { bytes: b, mime } = await imageBytesForPdf(file);
      const url = await toDataUrl(new Blob([b as Uint8Array<ArrayBuffer>], { type: mime }));
      const img = await loadImage(file);
      const s = viewSize(g), w = 0.4, hh = (w * s.width * img.naturalHeight) / img.naturalWidth / s.height;
      create("image", { x: 0.3, y: Math.max(0, 0.5 - hh / 2), w, h: hh }, { url } as Partial<EditObj>);
    } catch { setError(t("badImage")); }
    setTool("select");
  };

  const doUndo = () => { setH(undo); setSel(null); setResult(null); };
  const doRedo = () => { setH(redo); setResult(null); };

  // keyboard: undo/redo, delete, nudge
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); return e.shiftKey ? doRedo() : doUndo(); }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); return doRedo(); }
      if (e.key === "Escape") { setSel(null); setTool("select"); return; }
      if (!selected) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(selected.id); return; }
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (d[e.key]) { e.preventDefault(); const k = e.shiftKey ? 0.02 : 0.004; patch(selected.id, (o) => moveBox(o, d[e.key][0] * k, d[e.key][1] * k)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const generate = async () => {
    if (!bytes) return;
    const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify(fields.find((f) => f.name === k)?.value) !== JSON.stringify(v)));
    if (!objs.length && !Object.keys(changed).length) return setError(t("nothing"));
    setError(null); setBusy(true);
    try {
      const textImages: Record<number, string> = {};
      for (const o of objs) if (o.kind === "text" && !winAnsiSafe(o.text)) textImages[o.id] = textPng(o, geoms[o.page]);
      const out = await applyEdits(bytes, objs, changed, { flatten, textImages });
      setResult({ url: URL.createObjectURL(new Blob([out as Uint8Array<ArrayBuffer>], { type: "application/pdf" })), name: editedName(name) });
    } catch {
      setError(t("failed"));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setDoc(null); setBytes(null); setGeoms([]); setH(history([])); setResult(null); setThumbs([]); setError(null); setFields([]); };

  if (!doc) {
    return (
      <div className="mt-10">
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void open(f); }}
          className="fold rounded-[24px] border-2 border-dashed border-ink/25 dark:border-white/25 px-6 py-12 text-center">
          {loading ? <Loader2 className="mx-auto size-10 animate-spin text-heart" aria-hidden /> : <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />}
          <p className="mt-3 font-display text-2xl font-semibold">{t("drop")}</p>
          <button type="button" onClick={() => input.current?.click()} disabled={loading}
            className="mt-5 rounded-full hero-wash text-white px-6 py-3 font-semibold shadow-lg shadow-heart/25">{t("choose")}</button>
          <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ""; }} />
        </div>
        {error && <Alert>{error}</Alert>}
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
      </div>
    );
  }

  const isText = selected?.kind === "text" || (!selected && tool === "text");
  const hasStroke = selected ? ["rect", "ellipse", "line", "arrow", "ink"].includes(selected.kind) : ["rect", "ellipse", "line", "arrow", "ink"].includes(tool);
  const hasFill = selected ? selected.kind === "rect" || selected.kind === "ellipse" : tool === "rect" || tool === "ellipse";
  const curColor = selected && "color" in selected ? selected.color : style.color;

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <p className="sr-only" aria-live="polite">{notice}</p>
      <section aria-label={t("document")} className="min-w-0 flex flex-col gap-3">
        <div role="toolbar" aria-label={t("toolbar")} className="flex flex-wrap items-center gap-1 rounded-2xl bg-blush/70 dark:bg-night-2 p-1.5">
          {TOOLBAR.map(({ id, icon: I }) => (
            <button key={id} type="button" aria-pressed={tool === id} title={t(`tools.${id}`)} aria-label={t(`tools.${id}`)} data-tool={id}
              onClick={() => { if (id === "image") imgInput.current?.click(); setTool(id); if (id !== "select") setSel(null); }}
              className={`size-10 grid place-items-center rounded-xl transition-colors ${tool === id ? "bg-heart text-white shadow" : "hover:bg-white dark:hover:bg-night"}`}>
              <I className="size-[18px]" aria-hidden />
            </button>
          ))}
          <span className="mx-1 h-6 w-px bg-ink/15 dark:bg-white/20" aria-hidden />
          <IconBtn label={t("undo")} disabled={!h.past.length} onClick={doUndo}><Undo2 className="size-[18px]" /></IconBtn>
          <IconBtn label={t("redo")} disabled={!h.future.length} onClick={doRedo}><Redo2 className="size-[18px]" /></IconBtn>
          <span className="flex-1" />
          <IconBtn label={t("zoomOut")} disabled={zoom <= ZOOMS[0]} onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])}><ZoomOut className="size-4" /></IconBtn>
          <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)}%</span>
          <IconBtn label={t("zoomIn")} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])}><ZoomIn className="size-4" /></IconBtn>
        </div>
        <input ref={imgInput} type="file" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" className="sr-only" tabIndex={-1} aria-hidden data-testid="image-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f); else setTool("select"); e.target.value = ""; }} />
        <div className="flex items-center gap-2 text-sm text-ink/70 dark:text-white/65">
          <span className="min-w-0 flex-1 truncate font-medium text-ink dark:text-white" title={name}>{name}</span>
          <span className="tabular-nums">{t("pageOf", { n: cur + 1, total: geoms.length })}</span>
          <button type="button" onClick={reset} className="rounded-full px-3 py-1 font-semibold hover:bg-blush dark:hover:bg-night-2">{t("other")}</button>
        </div>
        <p className="text-sm text-ink/70 dark:text-white/65">{t(`hints.${tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow" ? "shape" : tool === "highlight" || tool === "underline" || tool === "strike" ? "mark" : tool}`)}</p>

        <div className="flex flex-col-reverse gap-3 md:flex-row">
          <nav aria-label={t("pages")} className="md:w-24 shrink-0">
            <ol className="flex md:flex-col gap-2 overflow-x-auto md:overflow-y-auto md:max-h-[75vh] pb-1">
              {geoms.map((g, i) => (
                <li key={i} className="shrink-0">
                  <button type="button" onClick={() => { setCur(i); setSel(null); }} aria-current={i === cur ? "page" : undefined} aria-label={t("goPage", { n: i + 1 })}
                    className={`relative block w-16 md:w-full rounded-lg border-2 overflow-hidden bg-white ${i === cur ? "border-heart" : "border-ink/10 dark:border-white/15"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {thumbs[i] ? <img src={thumbs[i]} alt="" className="w-full" /> : <span className="block w-full" style={{ aspectRatio: `${viewSize(g).width} / ${viewSize(g).height}` }} />}
                    <span className="absolute bottom-0 inset-x-0 bg-ink/75 text-white text-xs text-center tabular-nums">{i + 1}{objs.some((o) => o.page === i) ? " •" : ""}</span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <Sheet doc={doc} geom={geoms[cur]} index={cur} zoom={zoom} tool={tool} objs={objs.filter((o) => o.page === cur)} sel={sel} t={t}
            onSelect={setSel} onCreate={create}
            onDragStart={() => { const before = h.present; return () => setH((x) => settle(x, before)); }}
            onDrag={(id, f) => setH((x) => amend(x, x.present.map((o) => (o.id === id ? f(o) : o))))} />
        </div>
      </section>

      <aside className="flex flex-col gap-5">
        <section aria-labelledby="style-h" className="rounded-[20px] border-2 border-ink/10 dark:border-white/15 p-4 flex flex-col gap-3">
          <h2 id="style-h" className="font-display text-lg font-semibold">{selected ? t("selected", { what: t(`tools.${selected.kind}`) }) : t("style")}</h2>
          {selected?.kind === "text" && (
            <label className="flex flex-col gap-1 text-sm font-medium">{t("textContent")}
              <textarea ref={textArea} rows={3} value={selected.text} onChange={(e) => setText(selected, e.target.value)} data-testid="text-content"
                className="rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 py-2 outline-none focus:border-heart" />
            </label>
          )}
          {selected?.kind !== "image" && (
            <fieldset className="flex flex-wrap items-center gap-2">
              <legend className="text-sm font-medium mb-1">{t("color")}</legend>
              {COLORS.map((c) => (
                <label key={c} className={`size-8 rounded-full cursor-pointer border-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${curColor === c ? "border-heart ring-2 ring-heart/40" : "border-white dark:border-night"}`} style={{ background: c }}>
                  <input type="radio" name="edit-color" className="sr-only" checked={curColor === c} onChange={() => restyle({ color: c })} aria-label={c} />
                </label>
              ))}
              <label className="size-8 rounded-full overflow-hidden border-2 border-ink/15 cursor-pointer" title={t("custom")}>
                <input type="color" value={curColor} onChange={(e) => restyle({ color: e.target.value })} aria-label={t("custom")} className="size-10 -m-1 cursor-pointer" />
              </label>
            </fieldset>
          )}
          {isText && (
            <div className="grid grid-cols-[1fr_auto_auto] gap-2 items-end">
              <label className="flex flex-col gap-1 text-sm font-medium">{t("font")}
                <select value={selected?.kind === "text" ? selected.font : style.font} onChange={(e) => restyle({ font: e.target.value as FontId })}
                  className="h-10 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-2 dark:[&>option]:bg-night">
                  {FONTS.map((f) => <option key={f} value={f}>{t(`fonts.${f}`)}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">{t("size")}
                <input type="number" min={4} max={144} value={selected?.kind === "text" ? selected.size : style.size} onChange={(e) => restyle({ size: Math.min(144, Math.max(4, +e.target.value || 4)) })}
                  className="h-10 w-20 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-2" />
              </label>
              <label className="h-10 flex items-center gap-1.5 text-sm font-bold">
                <input type="checkbox" checked={selected?.kind === "text" ? selected.bold : style.bold} onChange={(e) => restyle({ bold: e.target.checked })} className="size-4 accent-heart" />{t("bold")}
              </label>
            </div>
          )}
          {hasStroke && (
            <label className="text-sm font-medium flex items-center gap-3">{t("width")}
              <input type="range" min={1} max={12} value={selected && "width" in selected ? selected.width : style.width} onChange={(e) => restyle({ width: +e.target.value })} className="flex-1 accent-heart" />
            </label>
          )}
          {hasFill && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!(selected && "fill" in selected ? selected.fill : style.fill)} onChange={(e) => restyle({ fill: e.target.checked ? "#ffe3e7" : null })} className="size-4 accent-heart" />{t("fill")}
            </label>
          )}
          {selected && (
            <button type="button" onClick={() => remove(selected.id)} className="self-start inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold hover:border-heart hover:text-heart-deep dark:hover:text-coral">
              <Trash2 className="size-4" aria-hidden />{t("delete")}
            </button>
          )}
        </section>

        {fields.length > 0 && (
          <section aria-labelledby="form-h" className="rounded-[20px] bg-blush/70 dark:bg-night-2 p-4 flex flex-col gap-3">
            <h2 id="form-h" className="font-display text-lg font-semibold flex items-center gap-2"><ClipboardList className="size-5 text-heart" aria-hidden />{t("form")}</h2>
            <p className="text-sm text-ink/70 dark:text-white/65">{t("formHint", { count: fields.length })}</p>
            <div className="flex flex-col gap-3 max-h-[50vh] overflow-y-auto pe-1">
              {fields.map((f) => <FieldInput key={f.name} f={f} value={values[f.name] ?? f.value} onChange={(v) => { setValues((x) => ({ ...x, [f.name]: v })); setResult(null); }} />)}
            </div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} className="mt-0.5 size-4 accent-heart" />{t("flatten")}</label>
          </section>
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
              <a href={result.url} download={result.name} className="inline-flex w-full items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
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

type T = ReturnType<typeof useTranslations<"edit">>;

function Alert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-3 rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{children}</p>;
}
function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="size-10 grid place-items-center rounded-xl hover:bg-white dark:hover:bg-night disabled:opacity-30">{children}</button>;
}

function FieldInput({ f, value, onChange }: { f: FormField; value: FieldValue; onChange: (v: FieldValue) => void }) {
  const cls = "w-full rounded-xl border-2 border-ink/15 dark:border-white/20 bg-white dark:bg-night px-3 outline-none focus:border-heart disabled:opacity-60";
  const id = `field-${f.name}`;
  if (f.type === "checkbox")
    return <label className="flex items-center gap-2 text-sm font-medium"><input id={id} type="checkbox" disabled={f.readOnly} checked={value === true} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-heart" />{f.name}</label>;
  if (f.type === "radio")
    return (
      <fieldset className="text-sm"><legend className="font-medium mb-1">{f.name}</legend>
        <div className="flex flex-wrap gap-3">{f.options!.map((o) => (
          <label key={o} className="flex items-center gap-1.5"><input type="radio" name={id} disabled={f.readOnly} checked={value === o} onChange={() => onChange(o)} className="size-4 accent-heart" />{o}</label>
        ))}</div>
      </fieldset>
    );
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-medium">{f.name}
      {f.type === "text" ? (f.multiline
        ? <textarea id={id} rows={3} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${cls} py-2`} />
        : <input id={id} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${cls} h-10`} />)
        : f.type === "dropdown"
          ? <select id={id} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${cls} h-10`}><option value="">—</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
          : <select id={id} multiple disabled={f.readOnly} value={value as string[]} onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))} className={`${cls} py-1`}>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>}
    </label>
  );
}

/** One page rendered by pdf.js with the editable objects on top. */
function Sheet({ doc, geom, index, zoom, tool, objs, sel, t, onSelect, onCreate, onDragStart, onDrag }: {
  doc: PDFDocumentProxy; geom: PageGeom; index: number; zoom: number; tool: ToolId; objs: EditObj[]; sel: number | null; t: T;
  onSelect: (id: number | null) => void;
  onCreate: (kind: Kind, box: { x: number; y: number; w: number; h: number; flip?: boolean }, extra?: Partial<EditObj>) => void;
  onDragStart: () => () => void; onDrag: (id: number, f: (o: EditObj) => EditObj) => void;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState(0);
  const [rendering, setRendering] = useState(true);
  const [draft, setDraft] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const [ink, setInk] = useState<[number, number][] | null>(null);
  const s = viewSize(geom);

  useEffect(() => {
    const el = outer.current!;
    const ro = new ResizeObserver(() => setFit(el.clientWidth - 24));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const base = fit ? Math.min(fit, window.innerHeight * 0.85 * (s.width / s.height)) : 0;
  const cssW = Math.round(base * zoom), cssH = Math.round((cssW * s.height) / s.width), scale = cssW / s.width;

  useEffect(() => {
    if (!cssW || !canvas.current) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let dead = false;
    setRendering(true);
    (async () => {
      const p = await doc.getPage(index + 1);
      if (dead) return;
      const vp = p.getViewport({ scale: (cssW / s.width) * Math.min(window.devicePixelRatio || 1, 2) });
      const c = canvas.current!;
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      task = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      try { await task.promise; if (!dead) setRendering(false); } catch { /* cancelled */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, index, cssW, s.width]);

  const frac = (e: { clientX: number; clientY: number }) => {
    const r = sheet.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (tool === "select") { if (e.target === e.currentTarget || e.target === canvas.current) onSelect(null); return; }
    if (tool === "image") return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = frac(e);
    if (tool === "text") return onCreate("text", { x: p.x, y: p.y, w: 0.1, h: 0.02 });
    if (tool === "ink") return setInk([[p.x, p.y]]);
    setDraft({ a: p, b: p });
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    if (ink) { const p = frac(e); setInk((k) => [...k!, [p.x, p.y]]); }
    else if (draft) setDraft({ ...draft, b: frac(e) });
  };
  const up = () => {
    if (ink) {
      const b = inkBox([ink]);
      onCreate("ink", b, { strokes: b.strokes } as Partial<EditObj>);
      setInk(null);
    } else if (draft) {
      const b = boxFromDrag(draft.a, draft.b);
      setDraft(null);
      const line = tool === "line" || tool === "arrow";
      if ((line ? Math.hypot(b.w * s.width, b.h * s.height) : Math.min(b.w * s.width, b.h * s.height)) < 3) return;
      onCreate(tool as Kind, b);
    }
  };

  const db = draft && boxFromDrag(draft.a, draft.b);
  return (
    <div ref={outer} className="min-w-0 flex-1 overflow-auto rounded-2xl bg-ink/5 dark:bg-white/5 p-3 max-h-[80vh]">
      <div ref={sheet} data-testid="page" className={`relative mx-auto bg-white shadow-[0_6px_24px_-10px_rgba(27,37,57,0.45)] select-none touch-none ${tool === "select" ? "" : tool === "text" ? "cursor-text" : "cursor-crosshair"}`}
        style={{ width: cssW, height: cssH }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={canvas} className="absolute inset-0 size-full pointer-events-none" aria-hidden />
        {rendering && <Loader2 className="absolute inset-0 m-auto size-8 animate-spin text-heart" aria-hidden />}
        {objs.map((o, i) => (
          <Obj key={o.id} o={o} n={i + 1} scale={scale} active={o.id === sel} interactive={tool === "select"} sheet={sheet} t={t}
            onSelect={() => onSelect(o.id)} onDragStart={onDragStart} onDrag={(f) => onDrag(o.id, f)} />
        ))}
        {db && <div className="absolute border-2 border-dashed border-heart bg-heart/10 pointer-events-none" style={{ left: `${db.x * 100}%`, top: `${db.y * 100}%`, width: `${db.w * 100}%`, height: `${db.h * 100}%` }} />}
        {ink && (
          <svg className="absolute inset-0 size-full pointer-events-none" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
            <polyline points={ink.map((p) => p.join(",")).join(" ")} fill="none" stroke="#ff2d46" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
        )}
      </div>
    </div>
  );
}

function Obj({ o, n, scale, active, interactive, sheet, t, onSelect, onDragStart, onDrag }: {
  o: EditObj; n: number; scale: number; active: boolean; interactive: boolean; sheet: React.RefObject<HTMLDivElement | null>; t: T;
  onSelect: () => void; onDragStart: () => () => void; onDrag: (f: (o: EditObj) => EditObj) => void;
}) {
  const drag = useRef<{ x: number; y: number; start: EditObj; corner: number | null; end: () => void } | null>(null);
  const start = (corner: number | null) => (e: RPointerEvent<HTMLElement>) => {
    if (!interactive) return;
    e.stopPropagation(); e.preventDefault();
    onSelect();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: o, corner, end: onDragStart() };
  };
  const move = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const r = sheet.current!.getBoundingClientRect();
    const dx = (e.clientX - d.x) / r.width, dy = (e.clientY - d.y) / r.height;
    onDrag(() => (d.corner === null ? moveBox(d.start, dx, dy) : resizeBox(d.start, d.corner, dx, dy)));
  };
  const up = () => { drag.current?.end(); drag.current = null; };
  const px = (pt: number) => Math.max(1, pt * scale);

  let body: React.ReactNode;
  switch (o.kind) {
    case "text":
      body = <span className="block whitespace-pre" style={{ font: `${o.bold ? 700 : 400} ${o.size * scale}px/${LINE_HEIGHT} ${CSS_FONT[o.font]}`, color: o.color }}>{o.text}</span>;
      break;
    // eslint-disable-next-line @next/next/no-img-element
    case "image": body = <img src={o.url} alt="" draggable={false} className="size-full pointer-events-none" />; break;
    case "highlight": body = <span className="block size-full mix-blend-multiply" style={{ background: o.color, opacity: 0.4 }} />; break;
    case "underline": case "strike":
      body = <span className="absolute inset-x-0" style={{ background: o.color, height: Math.max(1, o.h * 0.07 * (sheet.current?.clientHeight ?? 0)), ...(o.kind === "underline" ? { bottom: 0 } : { top: "50%" }) }} />;
      break;
    default: {
      const sw = px(o.width);
      body = (
        <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {o.kind === "rect" && <rect x={0} y={0} width={100} height={100} fill={o.fill ?? "none"} stroke={o.color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
          {o.kind === "ellipse" && <ellipse cx={50} cy={50} rx={50} ry={50} fill={o.fill ?? "none"} stroke={o.color} strokeWidth={sw} vectorEffect="non-scaling-stroke" />}
          {(o.kind === "line" || o.kind === "arrow") && (
            <>
              <defs><marker id={`ah-${o.id}`} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={4} markerHeight={4} orient="auto-start-reverse"><path d="M0 0L10 5L0 10" fill="none" stroke={o.color} strokeWidth={2} /></marker></defs>
              <line x1={0} y1={o.flip ? 100 : 0} x2={100} y2={o.flip ? 0 : 100} stroke={o.color} strokeWidth={sw} strokeLinecap="round" vectorEffect="non-scaling-stroke" markerEnd={o.kind === "arrow" ? `url(#ah-${o.id})` : undefined} />
            </>
          )}
          {o.kind === "ink" && o.strokes.map((st, i) => <polyline key={i} points={st.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} fill="none" stroke={o.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
        </svg>
      );
    }
  }
  return (
    <div data-testid="edit-obj" data-kind={o.kind} tabIndex={interactive ? 0 : -1} role="group" aria-label={`${t(`tools.${o.kind}`)} ${n}`}
      onFocus={interactive ? onSelect : undefined} onPointerDown={start(null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className={`absolute touch-none outline-none ${interactive ? "cursor-move" : "pointer-events-none"} ${active ? "ring-2 ring-heart ring-offset-1" : interactive ? "hover:ring-1 hover:ring-heart/60" : ""}`}
      style={{ left: `${o.x * 100}%`, top: `${o.y * 100}%`, width: `${o.w * 100}%`, height: `${o.h * 100}%` }}>
      {body}
      {active && interactive && [0, 1, 2, 3].map((c) => (
        <span key={c} data-testid={`handle-${c}`} aria-hidden onPointerDown={start(c)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className={`absolute size-4 -m-2 rounded-full border-2 border-white bg-heart shadow touch-none
            ${c === 0 ? "left-0 top-0 cursor-nwse-resize" : c === 1 ? "left-full top-0 cursor-nesw-resize" : c === 2 ? "left-full top-full cursor-nwse-resize" : "left-0 top-full cursor-nesw-resize"}`} />
      ))}
    </div>
  );
}
