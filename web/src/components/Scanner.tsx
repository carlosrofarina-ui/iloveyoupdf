"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowLeft, ArrowRight, Camera, Check, Crop, Download, ImagePlus, Loader2, Maximize, RotateCcw, RotateCw, ScanLine, Send, SquareDashed, Trash2, Video, X,
} from "lucide-react";
import { FILTERS, boundingRect, fullQuad, moveCorner, rotateQuad90, type Filter, type Quad } from "@/lib/scan/geometry";
import { PAGE_SIZES, buildIdPdf, buildPdf, watermarkPdf, type PageSize, type ScanPage } from "@/lib/scan/pdf";
import { MODE, MODES, type Mode } from "@/lib/scan/modes";
import { postTool } from "@/lib/upload";
import { getTool } from "@/lib/tools";
import { MAX_SIDE, QUALITIES, QUALITY, autoQuad, loadImage, render, renderMode, rotate90, toJpeg, type Quality } from "@/lib/scan/browser";

const OCR_LANGS = (getTool("ocr-pdf")!.fields[0] as { choices: string[] }).choices;
import { zip } from "@/lib/scan/zip";
import { outputNames } from "@/lib/scan/names";
import { takeHandoff } from "@/lib/handoff";
import { moveItem } from "@/lib/diff";
import { PhoneRelay } from "./PhoneRelay";
import { LiveScan } from "./LiveScan";
import { SaveToHistory } from "./account/SaveToHistory";

interface Page {
  id: number;
  name: string;
  src: HTMLCanvasElement;
  url: string; // display copy of src
  quad: Quad;
  rect: boolean;
  filter: Filter;
  preview?: string;
  arrived?: boolean; // came from the phone (live scan): already cropped, animated in
}
type Output = "single" | "batch";
type Result = { url: string; name: string };

let seq = 0;
const blobUrl = (c: HTMLCanvasElement, q = 0.85) =>
  new Promise<string>((res) => c.toBlob((b) => res(URL.createObjectURL(b!)), "image/jpeg", q));
const download = (bytes: Uint8Array, type: string) => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));

function Segmented<T extends string>({ label, value, options, onChange, name }: {
  label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; name: string;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold mb-2">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.v} className={`cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-medium transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${value === o.v
            ? "border-heart bg-heart text-white"
            : "border-ink/15 dark:border-white/20 hover:border-heart"}`}>
            <input type="radio" name={name} className="sr-only" checked={value === o.v} onChange={() => onChange(o.v)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Scanner({ relay }: { relay?: string } = {}) {
  const t = useTranslations("scan");
  const tr = useTranslations("relay");
  const [incoming, setIncoming] = useState<Result[]>([]);
  const [sent, setSent] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [pages, setPages] = useState<Page[]>([]);
  const [sel, setSel] = useState(0);
  const [size, setSize] = useState<PageSize>("a4");
  const [quality, setQuality] = useState<Quality>("high");
  const [output, setOutput] = useState<Output>("single");
  const [mode, setMode] = useState<Mode>("document");
  const [clean, setClean] = useState(false);
  const [ocr, setOcr] = useState(false);
  const [ocrLang, setOcrLang] = useState(OCR_LANGS[0]);
  const tf = useTranslations("fields");
  const [busy, setBusy] = useState<{ n: number; total: number } | null>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const [hasWebcam, setHasWebcam] = useState(false);
  const [webcam, setWebcam] = useState(false);
  const [over, setOver] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const page = pages[sel];
  const modeRef = useRef<Mode>("document");
  const chooseMode = (m: Mode) => {
    modeRef.current = m;
    setMode(m);
    setSize(MODE[m].size);
    if (MODE[m].pair) setOutput("single");
    setPages((cur) => cur.map((p) => ({ ...p, filter: MODE[m].filter })));
  };

  const add = useCallback(async (files: Blob[] | FileList, live = false) => {
    setError(null);
    setResults([]);
    for (const f of Array.from(files)) {
      const name = f instanceof File ? f.name : `scan-${seq + 1}.jpg`;
      try {
        const src = await loadImage(f);
        // live pages were already straightened and cropped on the phone
        const quad = live ? fullQuad(src.width, src.height) : autoQuad(src);
        const p: Page = { id: ++seq, name, src, url: await blobUrl(src), quad, rect: false, filter: MODE[modeRef.current].filter, arrived: live };
        setPages((cur) => {
          setSel(cur.length);
          return [...cur, p].slice(0, 50);
        });
      } catch {
        setError(t("badImage", { name }));
      }
    }
  }, [t]);

  useEffect(() => {
    const coarse = matchMedia("(pointer: coarse)").matches;
    setMobile(coarse);
    if (!coarse) navigator.mediaDevices?.enumerateDevices?.().then((d) => setHasWebcam(d.some((x) => x.kind === "videoinput"))).catch(() => {});
    const handed = takeHandoff().filter((f) => f.type.startsWith("image/"));
    if (handed.length) add(handed);
  }, [add]);

  // previews: re-render the selected/changed pages after a short pause
  const previewKey = `${clean}|` + pages.map((p) => `${p.id}:${p.filter}:${p.src.width}:${p.quad.map((c) => `${c.x | 0},${c.y | 0}`).join(";")}`).join("|");
  const rendered = useRef(new Map<number, string>());
  useEffect(() => {
    const timer = setTimeout(async () => {
      const next = new Map<number, string>();
      const updates: Record<number, string> = {};
      for (const p of pages) {
        const key = `${clean}:${p.filter}:${p.src.width}:${p.quad.map((c) => `${c.x | 0},${c.y | 0}`).join(";")}`;
        const old = rendered.current.get(p.id);
        if (old?.startsWith(key + "@") && p.preview) { next.set(p.id, old); continue; }
        const url = await blobUrl(render(p.src, p.quad, p.filter, 700, { deshadow: clean }), 0.8);
        next.set(p.id, `${key}@${url}`);
        updates[p.id] = url;
      }
      rendered.current = next;
      if (Object.keys(updates).length)
        setPages((cur) => cur.map((p) => {
          if (!updates[p.id]) return p;
          if (p.preview) URL.revokeObjectURL(p.preview);
          return { ...p, preview: updates[p.id] };
        }));
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  const update = (fn: (p: Page) => Page, all = false) =>
    setPages((cur) => cur.map((p, i) => (all || i === sel ? fn(p) : p)));

  const rotate = async () => {
    if (!page) return;
    const src = rotate90(page.src);
    const quad = rotateQuad90(page.quad, page.src.height);
    const url = await blobUrl(src);
    URL.revokeObjectURL(page.url);
    update((p) => ({ ...p, src, quad, url }));
  };

  const remove = (i: number) => {
    const p = pages[i];
    URL.revokeObjectURL(p.url);
    if (p.preview) URL.revokeObjectURL(p.preview);
    setPages((cur) => cur.filter((_, j) => j !== i));
    setSel((s) => Math.max(0, Math.min(s > i ? s - 1 : s, pages.length - 2)));
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= pages.length) return;
    setPages((cur) => moveItem(cur, i, j));
    setSel(j);
  };

  const applyAll = () => {
    if (!page) return;
    const { filter, rect } = page;
    setPages((cur) => cur.map((p) => ({ ...p, filter, rect, quad: rect && !p.rect ? boundingRect(p.quad) : p.quad })));
    setNotice(t("applied"));
    setTimeout(() => setNotice(null), 2500);
  };

  const make = async () => {
    setError(null);
    results.forEach((r) => URL.revokeObjectURL(r.url));
    setResults([]);
    const symbol = new Uint8Array(await (await fetch("/brand-symbol.png")).arrayBuffer());
    const [scale, q] = QUALITY[quality];
    const out: ScanPage[] = [];
    for (let i = 0; i < pages.length; i++) {
      setBusy({ n: i + 1, total: pages.length });
      await new Promise((r) => setTimeout(r, 0));
      const p = pages[i];
      for (const c of renderMode(p.src, p.quad, p.filter, MAX_SIDE * scale, mode, { deshadow: clean }))
        out.push({ jpeg: await toJpeg(c, q), width: c.width, height: c.height });
    }
    const pairs = MODE[mode].pair;
    const docs: ScanPage[][] = pairs || output !== "batch" ? [out] : out.map((x) => [x]);
    const build = (d: ScanPage[]) => (pairs
      ? buildIdPdf(Array.from({ length: Math.ceil(d.length / 2) }, (_, k) => [d[2 * k], d[2 * k + 1]] as [ScanPage, ScanPage | undefined]), symbol, !ocr)
      : buildPdf(d, size, symbol, !ocr));
    const names = outputNames(new Date(), docs.length, docs.length > 1);
    let pdfs = await Promise.all(docs.map(build));
    if (ocr) {
      setOcrBusy(true);
      const done: Uint8Array[] = [];
      for (let i = 0; i < pdfs.length; i++) {
        const form = new FormData();
        form.append("fileInput", new Blob([pdfs[i] as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), names.files[i]);
        form.append("languages", ocrLang);
        const res = await postTool("ocr-pdf", form, () => {}, names.files[i]);
        if (!res.ok) { setError(t("ocrFailed")); done.length = 0; break; }
        done.push(new Uint8Array(await res.blob.arrayBuffer()));
      }
      // OCR runs on the clean scan (it skips pages that already have text); the watermark goes on afterwards
      pdfs = await Promise.all((done.length === pdfs.length ? done : pdfs).map((b) => watermarkPdf(b, symbol)));
      setOcrBusy(false);
    }
    if (!names.zip) setResults([{ url: download(pdfs[0], "application/pdf"), name: names.files[0] }]);
    else setResults([{ url: download(zip(pdfs.map((data, i) => ({ name: names.files[i], data }))), "application/zip"), name: names.zip }]);
    setBusy(null);
  };

  /** Phone side of the relay: upload the finished file(s) to the waiting computer. */
  const sendToComputer = async () => {
    if (!relay) return;
    setSent("sending");
    try {
      for (const r of results) {
        const blob = await (await fetch(r.url)).blob();
        const form = new FormData();
        form.append("file", new File([blob], r.name, { type: blob.type }));
        const res = await fetch(`/api/relay/${relay}`, { method: "POST", body: form });
        if (!res.ok) throw new Error(String(res.status));
      }
      setSent("sent");
    } catch {
      setSent("error");
    }
  };

  /** Computer side: photos go to the editor, finished PDFs become downloads. */
  const receive = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length) add(imgs);
    const docs = files.filter((f) => !f.type.startsWith("image/"));
    if (docs.length) setIncoming((c) => [...c, ...docs.map((f) => ({ url: URL.createObjectURL(f), name: f.name }))]);
  };

  const reset = () => {
    setSent("idle");
    pages.forEach((p) => { URL.revokeObjectURL(p.url); if (p.preview) URL.revokeObjectURL(p.preview); });
    results.forEach((r) => URL.revokeObjectURL(r.url));
    setPages([]); setResults([]); setSel(0);
  };

  const btn = "inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold border-2 border-ink/15 dark:border-white/20 hover:border-heart hover:text-heart-deep dark:hover:text-coral disabled:opacity-40";

  return (
    <div className="mt-10 pb-16">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={`fold rounded-[28px] border-2 border-dashed px-6 py-8 sm:px-10 transition-colors ${over ? "border-heart bg-blush dark:bg-night-2" : "border-ink/20 dark:border-white/25"}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <ScanLine className="size-12 shrink-0 text-heart" strokeWidth={1.6} aria-hidden />
          <div className="flex-1">
            <p className="font-display text-2xl font-semibold text-balance">{t("drop")}</p>
            <p className="mt-1 text-sm text-ink/70 dark:text-white/65">{t("hint")}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          {mobile && (
            <button type="button" onClick={() => cameraInput.current?.click()} className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold shadow-lg shadow-heart/25">
              <Camera className="size-5" aria-hidden /> {t("camera")}
            </button>
          )}
          {hasWebcam && (
            <button type="button" onClick={() => setWebcam(true)} className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold shadow-lg shadow-heart/25">
              <Video className="size-5" aria-hidden /> {t("webcam")}
            </button>
          )}
          <button type="button" onClick={() => fileInput.current?.click()}
            className={mobile || hasWebcam ? `${btn} py-3 px-5` : "inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold shadow-lg shadow-heart/25"}>
            <ImagePlus className="size-5" aria-hidden /> {t("upload")}
          </button>
        </div>
        <input ref={cameraInput} data-testid="camera-input" type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        <input ref={fileInput} data-testid="file-input" type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        <p className="mt-5 text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
        {!relay && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <LiveScan onPage={(f) => add([f], true)} />
            <PhoneRelay onFiles={receive} compact />
          </div>
        )}
        {incoming.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-3" aria-live="polite">
            {incoming.map((r) => (
              <li key={r.url}><a href={r.url} download={r.name} className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-3 font-semibold"><Download className="size-5" aria-hidden /> {t("download", { file: r.name })}</a></li>
            ))}
          </ul>
        )}
      </div>

      {error && <p role="alert" className="mt-4 rounded-2xl bg-blush text-heart-deep px-4 py-3 font-medium">{error}</p>}

      <section aria-labelledby="mode-h" className="mt-8">
        <h2 id="mode-h" className="font-display text-xl font-semibold">{t("modeLabel")}</h2>
        <div role="radiogroup" aria-labelledby="mode-h" className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {MODES.map((m) => (
            <label key={m} data-testid={`mode-${m}`} className={`cursor-pointer rounded-2xl border-2 px-4 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${mode === m ? "border-heart bg-blush dark:bg-night-2" : "border-ink/10 dark:border-white/15 hover:border-heart"}`}>
              <input type="radio" name="scan-mode" className="sr-only" checked={mode === m} onChange={() => chooseMode(m)} />
              <span className="block font-semibold">{t(`modes.${m}`)}</span>
              <span className="mt-1 block text-xs text-ink/70 dark:text-white/65">{t(`modeHints.${m}`)}</span>
            </label>
          ))}
        </div>
        <label className="mt-4 flex items-start gap-2 text-sm">
          <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} className="mt-0.5 size-4 accent-heart" data-testid="deshadow" />
          <span><span className="font-semibold">{t("deshadow")}</span> <span className="text-ink/70 dark:text-white/65">{t("deshadowHint")}</span></span>
        </label>
      </section>

      {pages.length > 0 && (
        <>
          <section aria-labelledby="pages-h" className="mt-10">
            <h2 id="pages-h" className="font-display text-xl font-semibold pb-3 border-b-2 border-heart">{t("pages", { count: pages.length })}</h2>
            <ol className="mt-4 flex gap-4 overflow-x-auto pb-3 snap-x">
              {pages.map((p, i) => (
                <li key={p.id} className={`snap-start shrink-0 w-32 ${p.arrived ? "live-arrive" : ""}`} data-testid="scan-page">
                  <button type="button" onClick={() => setSel(i)} aria-label={t("edit", { n: i + 1 })} aria-current={i === sel}
                    className={`block w-32 h-40 rounded-xl overflow-hidden bg-white dark:bg-night-2 border-2 ${i === sel ? "border-heart ring-4 ring-heart/20" : "border-ink/10 dark:border-white/15"}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.preview ?? p.url} alt="" className="w-full h-full object-contain" />
                  </button>
                  <div className="mt-1.5 flex items-center justify-between text-sm">
                    <span className="font-semibold tabular-nums">{i + 1}</span>
                    <span className="flex">
                      <button type="button" className="p-1.5 rounded-lg hover:bg-blush dark:hover:bg-night-2 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t("moveLeft", { n: i + 1 })}><ArrowLeft className="size-4" aria-hidden /></button>
                      <button type="button" className="p-1.5 rounded-lg hover:bg-blush dark:hover:bg-night-2 disabled:opacity-30" disabled={i === pages.length - 1} onClick={() => move(i, 1)} aria-label={t("moveRight", { n: i + 1 })}><ArrowRight className="size-4" aria-hidden /></button>
                      <button type="button" className="p-1.5 rounded-lg hover:bg-blush dark:hover:bg-night-2 text-heart-deep dark:text-coral" onClick={() => remove(i)} aria-label={t("remove", { n: i + 1 })}><Trash2 className="size-4" aria-hidden /></button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {page && (
            <section aria-label={t("edit", { n: sel + 1 })} className="mt-8 grid gap-6 lg:grid-cols-[1fr_1fr]">
              <div>
                <CropBox page={page} onChange={(quad) => update((p) => ({ ...p, quad }))} hint={t("cornersHint")} />
              </div>
              <div className="space-y-6">
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btn} onClick={() => update((p) => ({ ...p, quad: p.rect ? boundingRect(autoQuad(p.src)) : autoQuad(p.src) }))}><ScanLine className="size-4" aria-hidden />{t("detect")}</button>
                  <button type="button" className={btn} onClick={() => update((p) => ({ ...p, quad: fullQuad(p.src.width, p.src.height) }))}><Maximize className="size-4" aria-hidden />{t("whole")}</button>
                  <button type="button" className={btn} onClick={rotate}><RotateCw className="size-4" aria-hidden />{t("rotate")}</button>
                </div>
                <Segmented name="crop" label={t("cropMode")} value={page.rect ? "rect" : "persp"}
                  options={[{ v: "persp", label: t("cropPerspective") }, { v: "rect", label: t("cropRect") }]}
                  onChange={(v) => update((p) => ({ ...p, rect: v === "rect", quad: v === "rect" ? boundingRect(p.quad) : p.quad }))} />
                <Segmented name="filter" label={t("filter")} value={page.filter}
                  options={FILTERS.map((f) => ({ v: f, label: t(`filters.${f}`) }))}
                  onChange={(filter) => update((p) => ({ ...p, filter }))} />
                <div className="flex items-center gap-3 flex-wrap">
                  <button type="button" className={btn} onClick={applyAll}><Check className="size-4" aria-hidden />{t("applyAll")}</button>
                  <span role="status" className="text-sm text-ink/70 dark:text-white/65">{notice}</span>
                </div>
                <figure>
                  <figcaption className="text-sm font-semibold mb-2">{t("preview")}</figcaption>
                  <div className="rounded-2xl bg-ink/5 dark:bg-white/5 p-3 grid place-items-center min-h-48">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {page.preview && <img data-testid="preview" src={page.preview} alt={t("page", { n: sel + 1 })} className="max-h-80 shadow-lg shadow-ink/15" />}
                  </div>
                </figure>
              </div>
            </section>
          )}

          <section className="mt-10 rounded-[28px] bg-blush/60 dark:bg-night-2 p-6 sm:p-8 space-y-6">
            <div className="grid gap-6 md:grid-cols-3">
              <Segmented name="size" label={t("pageSize")} value={size} options={PAGE_SIZES.map((v) => ({ v, label: t(`sizes.${v}`) }))} onChange={setSize} />
              <Segmented name="quality" label={t("quality")} value={quality} options={QUALITIES.map((v) => ({ v, label: t(`qualities.${v}`) }))} onChange={setQuality} />
              <Segmented name="output" label={t("output")} value={output} options={(["single", "batch"] as const).map((v) => ({ v, label: t(`outputs.${v}`) }))} onChange={setOutput} />
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={ocr} onChange={(e) => setOcr(e.target.checked)} className="size-4 accent-heart" data-testid="ocr" />{t("ocr")}
              </label>
              {ocr && (
                <label className="flex items-center gap-2 text-sm">{tf("languages.label")}
                  <select value={ocrLang} onChange={(e) => setOcrLang(e.target.value)} className="h-9 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-white dark:bg-night px-2">
                    {OCR_LANGS.map((l) => <option key={l} value={l}>{tf(`languages.${l}`)}</option>)}
                  </select>
                </label>
              )}
              {ocr && <span className="text-xs text-ink/70 dark:text-white/65">{t("ocrHint")}</span>}
            </div>
            <p className="text-sm text-ink/70 dark:text-white/65">{t("watermark")}</p>
            {results.length ? (
              <div className="flex flex-wrap items-center gap-3" aria-live="polite">
                <span className="font-semibold">{t("done")}</span>
                {results.map((r) => (
                  <a key={r.url} href={r.url} download={r.name} className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-6 py-3.5 font-semibold shadow-lg shadow-heart/25">
                    <Download className="size-5" aria-hidden /> {t("download", { file: r.name })}
                  </a>
                ))}
                {!relay && results.map((r) => <SaveToHistory key={`save-${r.url}`} url={r.url} name={r.name} tool="scan-to-pdf" />)}
                {relay && (
                  <button type="button" onClick={sendToComputer} disabled={sent === "sending" || sent === "sent"} data-testid="relay-send"
                    className="inline-flex items-center gap-2 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3.5 font-semibold disabled:opacity-80">
                    {sent === "sending" ? <Loader2 className="size-5 animate-spin" aria-hidden /> : sent === "sent" ? <Check className="size-5" aria-hidden /> : <Send className="size-5" aria-hidden />}
                    {sent === "sent" ? tr("sent") : tr("send")}
                  </button>
                )}
                {sent === "error" && <span role="alert" className="font-medium text-heart-deep dark:text-coral">{tr("sendError")}</span>}
                <button type="button" onClick={reset} className={btn}><RotateCcw className="size-4" aria-hidden />{t("again")}</button>
              </div>
            ) : (
              <button type="button" onClick={make} disabled={!!busy}
                className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-7 py-4 text-lg font-semibold shadow-lg shadow-heart/25 disabled:opacity-70">
                {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Crop className="size-5" aria-hidden />}
                {ocrBusy ? t("ocrWorking") : busy ? t("working", { n: busy.n, total: busy.total }) : output === "batch" && pages.length > 1 ? t("makeBatch") : t("make")}
              </button>
            )}
          </section>
        </>
      )}

      {webcam && <Webcam onClose={() => setWebcam(false)} onShot={(b) => add([b])} />}
    </div>
  );
}

/** The photo with 4 draggable (and arrow-key movable) corner handles. */
function CropBox({ page, onChange, hint }: { page: Page; onChange: (q: Quad) => void; hint: string }) {
  const t = useTranslations("scan");
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const { width: W, height: H } = page.src;
  const toImg = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(W, Math.max(0, ((e.clientX - r.left) / r.width) * W)), y: Math.min(H, Math.max(0, ((e.clientY - r.top) / r.height) * H)) };
  };
  const onMove = (e: RPointerEvent) => {
    if (drag.current === null) return;
    onChange(moveCorner(page.quad, drag.current, toImg(e), page.rect));
  };
  const onKey = (i: number) => (e: RKeyboardEvent) => {
    const step = (e.shiftKey ? 0.05 : 0.01) * Math.max(W, H);
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const p = page.quad[i];
    onChange(moveCorner(page.quad, i, { x: Math.min(W, Math.max(0, p.x + d[0])), y: Math.min(H, Math.max(0, p.y + d[1])) }, page.rect));
  };
  const pts = page.quad.map((p) => `${p.x},${p.y}`).join(" ");
  const names = ["↖", "↗", "↘", "↙"];
  return (
    <figure>
      <div ref={box} className="relative select-none touch-none mx-auto rounded-xl overflow-visible bg-ink" style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc(70vh * ${W / H}))` }}
        onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={page.url} alt="" draggable={false} className="absolute inset-0 w-full h-full rounded-xl" />
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
          <path d={`M0 0H${W}V${H}H0Z M${pts.split(" ").join(" L")}Z`} fillRule="evenodd" fill="rgb(15 22 38 / 0.55)" />
          <polygon points={pts} fill="rgb(255 45 70 / 0.08)" stroke="#FF2D46" strokeWidth={3} vectorEffect="non-scaling-stroke" />
        </svg>
        {page.quad.map((p, i) => (
          <button key={i} type="button" data-testid={`corner-${i}`} aria-label={`${names[i]} ${hint}`}
            onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); drag.current = i; }}
            onPointerMove={onMove} onPointerUp={() => (drag.current = null)} onKeyDown={onKey(i)}
            className="absolute size-9 -translate-x-1/2 -translate-y-1/2 grid place-items-center cursor-grab active:cursor-grabbing"
            style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}>
            <span className="size-5 rounded-full bg-white border-4 border-heart shadow-md shadow-ink/40" />
          </button>
        ))}
      </div>
      <figcaption className="mt-3 text-sm text-ink/70 dark:text-white/65 flex items-center gap-2"><SquareDashed className="size-4" aria-hidden />{t("cornersHint")}</figcaption>
    </figure>
  );
}

function Webcam({ onClose, onShot }: { onClose: () => void; onShot: (b: Blob) => void }) {
  const t = useTranslations("scan");
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } } })
      .then((s) => { stream = s; if (video.current) { video.current.srcObject = s; video.current.play().catch(() => {}); } })
      .catch(() => setErr(true));
    return () => stream?.getTracks().forEach((tr) => tr.stop());
  }, []);
  const shoot = () => {
    const v = video.current!;
    if (!v.videoWidth) return;
    const c = Object.assign(document.createElement("canvas"), { width: v.videoWidth, height: v.videoHeight });
    c.getContext("2d")!.drawImage(v, 0, 0);
    c.toBlob((b) => b && onShot(b), "image/jpeg", 0.92);
  };
  return (
    <div role="dialog" aria-modal aria-label={t("webcamTitle")} className="fixed inset-0 z-50 bg-night/90 grid place-items-center p-4">
      <div className="w-full max-w-3xl rounded-3xl bg-paper dark:bg-night p-4 space-y-4">
        {err ? <p role="alert" className="p-6 text-center font-medium">{t("noCamera")}</p>
          : <video ref={video} playsInline muted className="w-full rounded-2xl bg-ink aspect-video" />}
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="inline-flex items-center gap-2 rounded-full px-5 py-3 font-semibold border-2 border-ink/15 dark:border-white/20"><X className="size-4" aria-hidden />{t("close")}</button>
          {!err && <button type="button" onClick={shoot} className="inline-flex items-center gap-2 rounded-full hero-wash text-white px-6 py-3 font-semibold"><Camera className="size-5" aria-hidden />{t("shoot")}</button>}
        </div>
      </div>
    </div>
  );
}
