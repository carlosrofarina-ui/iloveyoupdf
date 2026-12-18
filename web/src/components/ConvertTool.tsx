"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { CheckCircle2, Download, FileArchive, FileUp, Loader2, RotateCcw, ShieldCheck, X } from "lucide-react";
import { getTool, accepts, choiceKey } from "@/lib/tools";
import { CONVERT, MIME } from "@/lib/convert/spec";
import { parsePages } from "@/lib/convert/pages";
import { convert, openPdf, zipAll, type Output, type Progress } from "@/lib/convert/browser";
import { takeHandoff } from "@/lib/handoff";
import { recordOperation } from "@/lib/operations-client";

type Result = Output & { url: string };
const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const field = "mt-1 w-full h-12 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 text-base dark:bg-night focus:border-heart outline-none";

/** HEIC/WebP/TIFF → PDF/JPG/PNG and PDF → PNG/SVG, in the browser (src/lib/convert). */
export default function ConvertTool({ toolId }: { toolId: string }) {
  const tool = getTool(toolId)!;
  const spec = CONVERT[toolId];
  const t = useTranslations();
  const tc = useTranslations("convert");
  const [files, setFiles] = useState<File[]>([]);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageRange, setPageRange] = useState("");
  const [dpi, setDpi] = useState("150");
  const [quality, setQuality] = useState("0.8");
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [bundle, setBundle] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const multi = tool.max > 1;
  const busy = progress !== null;

  const add = (list: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !accepts(tool, f.name, f.type));
    if (bad) setError(t("errors.wrong_type", { name: bad.name }));
    const ok = incoming.filter((f) => accepts(tool, f.name, f.type));
    setFiles((cur) => (multi ? [...cur, ...ok] : ok.slice(0, 1)).slice(0, tool.max));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { const h = takeHandoff(); if (h.length) add(h); }, []);

  // PDF tools: open the document to show (and check against) its page count
  useEffect(() => {
    if (!spec.pages || !files[0]) { setDoc(null); return; }
    let alive = true;
    openPdf(files[0]).then((d) => { if (alive) setDoc(d); }, () => alive && setError(t("errors.bad_type")));
    return () => { alive = false; };
  }, [files, spec.pages, t]);

  const clearResults = () => {
    results.forEach((r) => URL.revokeObjectURL(r.url));
    if (bundle) URL.revokeObjectURL(bundle.url);
    setResults([]); setBundle(null); setFailed([]);
  };
  const reset = () => { clearResults(); setFiles([]); setPageRange(""); setError(null); };

  const pages = doc ? parsePages(pageRange, doc.numPages) : null;

  const run = async () => {
    setError(null);
    if (!files.length) return setError(t("errors.no_file"));
    if (spec.pages && (!doc || !pages)) return setError(tc("badPages", { count: doc?.numPages ?? 0 }));
    clearResults();
    setProgress({ done: 0, total: spec.pages ? pages!.length : files.length });
    try {
      const { outputs, failed: bad } = await convert(toolId, files, { quality: Number(quality), dpi: Number(dpi), pages: pages ?? undefined, doc: doc ?? undefined }, setProgress);
      const out = outputs.map((o) => ({ ...o, url: URL.createObjectURL(o.blob) }));
      setResults(out);
      setFailed(bad);
      if (out.length > 1) {
        const z = await zipAll(outputs, `iloveyoupdf-${toolId}.zip`);
        setBundle({ ...z, url: URL.createObjectURL(z.blob) });
      }
      if (!out.length) setError(tc("failed", { name: bad.join(", ") }));
      void recordOperation({
        tool: toolId, fileNames: files.map((f) => f.name), options: spec.pages ? { pageRange, ...(spec.to === "png" ? { dpi } : {}) } : spec.to === "jpg" ? { quality } : {},
        inputSize: files.reduce((s, f) => s + f.size, 0), outputSize: outputs.reduce((s, o) => s + o.blob.size, 0),
        status: !out.length ? "failed" : bad.length ? "partial" : "succeeded",
      });
    } catch {
      setError(tc("failed", { name: files.map((f) => f.name).join(", ") }));
    } finally {
      setProgress(null);
    }
  };

  const qualityField = tool.fields.find((f) => f.name === "quality");
  const dpiField = tool.fields.find((f) => f.name === "dpi");

  if (results.length) {
    const preview = spec.to !== "pdf";
    return (
      <div className="mt-8 flex flex-col gap-6" data-testid="convert-results">
        <div className="glass rounded-[24px] p-6 sm:p-8">
          <p className="flex items-center gap-3 font-display text-2xl font-semibold">
            <CheckCircle2 className="size-7 text-emerald-600 dark:text-emerald-400" aria-hidden />
            {tc("ready", { count: results.length })}
          </p>
          {failed.length > 0 && <p role="alert" className="mt-3 text-heart-deep dark:text-coral font-medium">{tc("partial", { name: failed.join(", ") })}</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            {(bundle ?? results[0]) && (
              <a href={(bundle ?? results[0]).url} download={(bundle ?? results[0]).name} data-testid="download-main"
                className="btn-glow inline-flex items-center gap-3 rounded-full hero-wash text-white px-7 py-3.5 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)]">
                {bundle ? <FileArchive className="size-5" aria-hidden /> : <Download className="size-5" aria-hidden />}
                {bundle ? tc("downloadZip") : t("tool.download", { file: results[0].name })}
              </a>
            )}
            <button type="button" onClick={reset} className="inline-flex items-center gap-2 rounded-full border-2 border-ink/20 dark:border-white/25 px-6 py-3 font-semibold hover:border-heart">
              <RotateCcw className="size-4" aria-hidden />{t("tool.again")}
            </button>
          </div>
        </div>
        {(results.length > 1 || preview) && (
          <ul className="grid gap-3 grid-cols-2 sm:grid-cols-3" aria-label={tc("files")}>
            {results.map((r) => (
              <li key={r.name} className="rounded-2xl bg-blush/70 dark:bg-night-2 p-3 flex flex-col gap-2 min-w-0">
                {preview && (
                  // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                  <img src={r.url} alt="" loading="lazy" className="aspect-[4/5] w-full object-contain rounded-xl bg-white" />
                )}
                <span className="truncate text-sm font-medium" title={r.name}>{r.name}</span>
                <span className="flex items-center justify-between gap-2 text-sm text-ink/65 dark:text-white/60">
                  {fmtSize(r.blob.size)}
                  <a href={r.url} download={r.name} className="inline-flex items-center gap-1 font-semibold text-heart-deep dark:text-coral underline underline-offset-4"
                    aria-label={t("tool.download", { file: r.name })}>
                    <Download className="size-4" aria-hidden />{MIME[spec.to].split("/")[1].replace("svg+xml", "svg").replace("jpeg", "jpg").toUpperCase()}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="mt-8 flex flex-col gap-8">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={`glass rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-[colors,transform] ${over ? "border-heart bg-blush dark:bg-night-2 scale-[1.01]" : "border-ink/25 dark:border-white/25"}`}
      >
        <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
        <p className="mt-3 font-display text-2xl font-semibold">{t("tool.drop", { what: multi ? t("tool.dropMany") : t("tool.dropOne") })}</p>
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">
          {multi ? t("tool.chooseMany") : t("tool.choose")}
        </button>
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{tc("accepted", { types: tool.accept.split(",").filter((a) => a.startsWith(".")).join(" ") })}</p>
        <input ref={input} type="file" accept={tool.accept} multiple={multi} className="sr-only" tabIndex={-1} aria-hidden
          data-testid="file-input" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
      </div>

      {files.length > 0 && (
        <section aria-labelledby="files-h">
          <h2 id="files-h" className="font-display text-xl font-semibold">{t("tool.files")}</h2>
          <ol className="mt-3 flex flex-col gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-2xl bg-blush/70 dark:bg-night-2 px-4 py-3">
                {multi && <span className="font-display font-extrabold text-heart-deep dark:text-coral w-6 tabular-nums">{i + 1}</span>}
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium">{f.name}</span>
                  <span className="text-sm text-ink/65 dark:text-white/60">
                    {fmtSize(f.size)}{spec.pages && doc && ` · ${tc("pageCount", { count: doc.numPages })}`}
                  </span>
                </span>
                <button type="button" aria-label={t("tool.remove", { name: f.name })} title={t("tool.remove", { name: f.name })} disabled={busy}
                  onClick={() => setFiles((c) => c.filter((_, j) => j !== i))} className="size-9 grid place-items-center rounded-full hover:bg-white dark:hover:bg-night">
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}

      {(spec.pages || qualityField) && (
        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="font-display text-xl font-semibold mb-3">{t("tool.options")}</legend>
          {spec.pages && (
            <div>
              <label htmlFor="f-pageRange" className="font-medium">{t("fields.pageRange.label")}</label>
              <input id="f-pageRange" value={pageRange} onChange={(e) => setPageRange(e.target.value)} inputMode="numeric" dir="ltr"
                placeholder={doc ? `1-${doc.numPages}` : "1-3,5"} aria-describedby="f-pageRange-h" aria-invalid={!!doc && !pages} className={field} />
              <p id="f-pageRange-h" className={`mt-1 text-sm ${doc && !pages ? "text-heart-deep dark:text-coral" : "text-ink/65 dark:text-white/60"}`}>
                {doc && !pages ? tc("badPages", { count: doc.numPages }) : doc && pages ? tc("selected", { count: pages.length }) : t("fields.pageRange.hint")}
              </p>
            </div>
          )}
          {dpiField?.kind === "select" && (
            <div>
              <label htmlFor="f-dpi" className="font-medium">{t("fields.dpi.label")}</label>
              <select id="f-dpi" value={dpi} onChange={(e) => setDpi(e.target.value)} className={field}>
                {dpiField.choices.map((c) => <option key={c} value={c}>{t(`fields.dpi.${choiceKey(c)}`)}</option>)}
              </select>
            </div>
          )}
          {qualityField?.kind === "select" && (
            <div>
              <label htmlFor="f-quality" className="font-medium">{t("fields.quality.label")}</label>
              <select id="f-quality" value={quality} onChange={(e) => setQuality(e.target.value)} className={field}>
                {qualityField.choices.map((c) => <option key={c} value={c}>{t(`fields.quality.${choiceKey(c)}`)}</option>)}
              </select>
            </div>
          )}
          {spec.to === "svg" && <p className="sm:col-span-2 rounded-2xl bg-blush dark:bg-night-2 px-4 py-3 text-sm" data-testid="svg-note">{tc("svgNote")}</p>}
        </fieldset>
      )}

      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}

      <div className="flex flex-col gap-4">
        <button type="button" onClick={run} disabled={busy || !files.length} data-testid="convert-run"
          className="btn-glow self-start inline-flex items-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-60">
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
          {t(`tools.${tool.id}.name`)}
        </button>
        {progress && (
          <div role="status" aria-live="polite">
            <p className="text-sm font-medium">
              {progress.stage === "heic" && progress.done === 0 ? tc("loadingDecoder") : tc("converting", { done: Math.min(progress.done + 1, progress.total), total: progress.total })}
            </p>
            <div className="mt-2 h-2 rounded-full bg-blush dark:bg-night-2 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-full hero-wash bar-shine transition-[width] duration-300" style={{ width: `${Math.max(6, (progress.done / Math.max(1, progress.total)) * 100)}%` }} />
            </div>
          </div>
        )}
        <p className="flex items-center gap-2 text-sm text-ink/70 dark:text-white/65"><ShieldCheck className="size-4 shrink-0" aria-hidden />{t("tool.local")}</p>
      </div>
    </div>
  );
}
