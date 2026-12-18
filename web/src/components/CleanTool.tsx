"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Download, FileUp, Info, Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfjs } from "@/lib/sign/browser";
import { takeHandoff } from "@/lib/handoff";
import { isBlank, type Sensitivity } from "@/lib/clean/blank";
import { duplicateGroups, MIN_TEXT, normText } from "@/lib/clean/dupes";
import { chapterRanges, fileNames, flattenOutline, maxLevel, type Mark } from "@/lib/clean/bookmarks";
import { MB } from "@/lib/clean/size";
import { formatRanges } from "@/lib/pages/select";
import type { PageInfo } from "@/lib/clean/browser";
import { PhoneRelay } from "./PhoneRelay";

export type CleanId = "remove-blank-pages" | "remove-duplicate-pages" | "split-pdf-by-size" | "split-pdf-by-bookmarks";
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");
const human = (b: number) => (b >= MB ? `${(b / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const LEVELS: Sensitivity[] = ["low", "medium", "high"];

/** Blank/duplicate page removal and split by size/bookmarks, all in the browser. */
export default function CleanTool({ toolId }: { toolId: CleanId }) {
  const t = useTranslations();
  const analyze = toolId === "remove-blank-pages" || toolId === "remove-duplicate-pages";
  const [file, setFile] = useState<File | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState<PageInfo[] | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [sens, setSens] = useState<Sensitivity>("medium");
  const [removed, setRemoved] = useState<Set<number>>(new Set());
  const [marks, setMarks] = useState<Mark[] | null>(null);
  const [level, setLevel] = useState(1);
  const [mb, setMb] = useState("10");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [parts, setParts] = useState<{ pages: number; bytes: number }[] | null>(null);
  const [oversized, setOversized] = useState<number[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);

  const clearResult = () => { setResult(null); setParts(null); setOversized([]); };

  const open = useCallback(async (f: File) => {
    setError(null); setResult(null); setParts(null); setOversized([]); setPages(null); setMarks(null); setRemoved(new Set());
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setError(t("errors.wrong_type", { name: f.name }));
    const data = new Uint8Array(await f.arrayBuffer());
    try {
      const pdfjs = await loadPdfjs();
      await docRef.current?.loadingTask.destroy();
      const doc = await pdfjs.getDocument({ data: data.slice() }).promise;
      docRef.current = doc;
      setFile(f); setBytes(data); setTotal(doc.numPages);
      const lib = await import("@/lib/clean/browser");
      if (toolId === "split-pdf-by-bookmarks") {
        const m = flattenOutline(await lib.readOutline(doc));
        setMarks(m); setLevel(1);
      } else if (analyze) {
        setProgress(0);
        const info = await lib.analyzePages(doc, (n) => setProgress(n));
        if (docRef.current !== doc) return;
        setPages(info); setProgress(null);
      }
    } catch {
      setProgress(null); setFile(null); setBytes(null);
      setError(t("clean.badPdf"));
    }
  }, [t, toolId, analyze]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed[0]) open(handed[0]);
    return () => { docRef.current?.loadingTask.destroy(); };
  }, [open]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  // default choices, recomputed when the analysis or the sensitivity changes
  const groups = useMemo(() => (pages && toolId === "remove-duplicate-pages" ? duplicateGroups(pages) : []), [pages, toolId]);
  useEffect(() => {
    if (!pages) return;
    if (toolId === "remove-blank-pages") setRemoved(new Set(pages.flatMap((p, i) => (isBlank(p.ink, p.textChars, sens) ? [i] : []))));
    else setRemoved(new Set(groups.flatMap((g) => g.slice(1))));
    clearResult();
  }, [pages, sens, groups, toolId]);

  const toggle = (i: number) => { setRemoved((cur) => { const n = new Set(cur); if (n.has(i)) n.delete(i); else n.add(i); return n; }); clearResult(); };

  const ranges = useMemo(() => (marks ? chapterRanges(marks, level, total) : []), [marks, level, total]);
  const names = useMemo(() => (file ? fileNames(ranges, baseName(file.name)) : []), [ranges, file]);
  const limitMb = Number(mb.replace(",", "."));
  const limitOk = Number.isFinite(limitMb) && limitMb > 0;

  const download = (data: Uint8Array, name: string, type: string) =>
    setResult({ url: URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type })), name });

  const run = async () => {
    if (!bytes || !file) return;
    setError(null);
    const base = baseName(file.name);
    const lib = await import("@/lib/clean/browser");
    setBusy(true);
    try {
      if (analyze) {
        if (!removed.size) return setError(t("clean.nothing"));
        if (removed.size >= total) return setError(t("clean.keepOne"));
        const keep = Array.from({ length: total }, (_, i) => i).filter((i) => !removed.has(i));
        download(await lib.keepPages(bytes, keep), `${base}-${toolId === "remove-blank-pages" ? "no-blanks" : "no-duplicates"}.pdf`, "application/pdf");
      } else if (toolId === "split-pdf-by-size") {
        if (!limitOk) return setError(t("clean.sizeBad"));
        setProgress(0);
        const out = await lib.splitBySize(bytes, limitMb * MB, base, (p) => setProgress(Math.round(p * 100)));
        setParts(out.parts); setOversized(out.oversized);
        download(out.zip, `${base}-parts.zip`, "application/zip");
      } else {
        if (!ranges.length) return;
        download(await lib.splitByRanges(bytes, ranges, names), `${base}-chapters.zip`, "application/zip");
      }
    } catch {
      setError(t("clean.badPdf"));
    } finally {
      setBusy(false); setProgress(null);
    }
  };

  const reset = () => { docRef.current?.loadingTask.destroy(); docRef.current = null; setFile(null); setBytes(null); setPages(null); setMarks(null); clearResult(); setError(null); };
  const pill = (on: boolean) => `cursor-pointer rounded-full border-2 px-4 py-2 text-sm font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-heart ${on ? "border-heart bg-heart text-white" : "border-ink/15 dark:border-white/20 hover:border-heart"}`;
  const note = "flex gap-3 rounded-2xl px-4 py-3 text-sm";

  const runLabel = toolId === "remove-blank-pages" || toolId === "remove-duplicate-pages" ? t("clean.runRemove", { count: removed.size })
    : toolId === "split-pdf-by-size" ? t("clean.runSize", { mb: limitOk ? limitMb : "…" }) : t("clean.runBookmarks", { count: ranges.length });
  const canRun = file && progress === null && (analyze ? !!pages : toolId === "split-pdf-by-size" ? true : ranges.length > 0);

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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 truncate text-sm text-ink/70 dark:text-white/65"><span className="font-semibold text-ink dark:text-white">{file.name}</span> ({t("clean.pages", { count: total })})</p>
            <button type="button" onClick={reset} className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4"><RotateCcw className="size-4" aria-hidden /> {t("clean.other")}</button>
          </div>

          {analyze && progress !== null && (
            <div role="status" className="flex flex-col gap-2">
              <p className="flex items-center gap-2 font-medium"><Loader2 className="size-4 animate-spin text-heart" aria-hidden /> {t("clean.analyzing", { n: progress, total })}</p>
              <div className="h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/15"><div className="h-full hero-wash transition-[width]" style={{ width: `${(progress / Math.max(total, 1)) * 100}%` }} /></div>
            </div>
          )}

          {toolId === "remove-blank-pages" && pages && (
            <fieldset>
              <legend className="font-display text-xl font-semibold mb-3">{t("clean.sensitivity")}</legend>
              <div className="flex flex-wrap gap-2">
                {LEVELS.map((l) => (
                  <label key={l} className={pill(sens === l)}>
                    <input type="radio" name="sens" className="sr-only" checked={sens === l} onChange={() => setSens(l)} />{t(`clean.sens_${l}`)}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-sm text-ink/70 dark:text-white/65">{t("clean.sensHint")}</p>
            </fieldset>
          )}

          {analyze && pages && (
            <section aria-labelledby="cl-h" className="flex flex-col gap-4">
              <div>
                <h2 id="cl-h" className="font-display text-xl font-semibold" data-testid="clean-summary">
                  {toolId === "remove-blank-pages" ? t("clean.blankFound", { count: removed.size }) : t("clean.dupFound", { count: groups.length })}
                </h2>
                <p className="text-sm text-ink/70 dark:text-white/65">{toolId === "remove-blank-pages" ? t("clean.blankHint") : groups.length ? t("clean.dupHint") : ""}</p>
              </div>
              {toolId === "remove-blank-pages" ? (
                <ol className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-4" data-testid="page-grid">
                  {pages.map((p, i) => <Cell key={i} i={i} src={p.thumb} gone={removed.has(i)} onToggle={toggle} label={t("clean.page", { n: i + 1 })} tag={removed.has(i) ? t("clean.willRemove") : t("clean.keeps")} />)}
                </ol>
              ) : groups.map((g, gi) => (
                <div key={gi} className="glass rounded-[20px] p-4" data-testid="dup-group">
                  <h3 className="font-semibold">{t("clean.group", { n: gi + 1, pages: formatRanges(g).replace(/,/g, ", ") })}
                    <span className="ms-2 rounded-full bg-blush dark:bg-night-2 px-2 py-0.5 text-xs font-semibold text-heart-deep dark:text-coral">{normText(pages[g[0]].text).length >= MIN_TEXT ? t("clean.byText") : t("clean.byImage")}</span>
                  </h3>
                  <ol className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-4">
                    {g.map((i) => <Cell key={i} i={i} src={pages[i].thumb} gone={removed.has(i)} onToggle={toggle} label={t("clean.page", { n: i + 1 })} tag={removed.has(i) ? t("clean.willRemove") : t("clean.keeps")} />)}
                  </ol>
                </div>
              ))}
            </section>
          )}

          {toolId === "split-pdf-by-size" && (
            <div>
              <label htmlFor="cl-mb" className="font-display text-xl font-semibold">{t("clean.sizeLabel")}</label>
              <div className="mt-2 flex items-center gap-2">
                <input id="cl-mb" value={mb} onChange={(e) => { setMb(e.target.value); clearResult(); }} inputMode="decimal" dir="ltr" aria-invalid={!limitOk} aria-describedby="cl-mb-h"
                  className={`w-32 h-12 rounded-xl border-2 bg-transparent px-3 text-base dark:bg-night outline-none ${limitOk ? "border-ink/15 dark:border-white/20 focus:border-heart" : "border-heart-deep"}`} />
                <span className="font-semibold">MB</span>
              </div>
              <p id="cl-mb-h" className="mt-1 text-sm text-ink/65 dark:text-white/60">{limitOk ? t("clean.sizeHint", { size: human(bytes?.length ?? 0) }) : t("clean.sizeBad")}</p>
              {progress !== null && <p role="status" className="mt-3 flex items-center gap-2 font-medium"><Loader2 className="size-4 animate-spin text-heart" aria-hidden /> {t("clean.splitting", { pct: progress })}</p>}
              {parts && (
                <div className="mt-5" data-testid="size-parts">
                  <p className="font-semibold">{t("clean.partsDone", { count: parts.length })}</p>
                  {/* the parts as segments of one bar, proportional to their page count */}
                  <div className="mt-2 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                    {parts.map((p, i) => <span key={i} className={i % 2 ? "bg-heart/60" : "hero-wash"} style={{ flexGrow: p.pages }} />)}
                  </div>
                  <ul className="mt-3 grid gap-1 text-sm tabular-nums">
                    {parts.map((p, i) => <li key={i}>{t("clean.partRow", { n: i + 1, pages: p.pages, size: human(p.bytes) })}</li>)}
                  </ul>
                </div>
              )}
              {oversized.length > 0 && (
                <p role="alert" className={`${note} mt-4 bg-amber-100 text-amber-950 dark:bg-amber-400/15 dark:text-amber-100`} data-testid="oversized">
                  <TriangleAlert className="size-5 shrink-0" aria-hidden />{t("clean.oversized", { count: oversized.length, pages: oversized.join(", "), mb: limitMb })}
                </p>
              )}
            </div>
          )}

          {toolId === "split-pdf-by-bookmarks" && marks && (marks.length === 0 ? (
            <p role="alert" className={`${note} bg-blush text-ink dark:bg-night-2 dark:text-white`} data-testid="no-bookmarks">
              <Info className="size-5 shrink-0 text-heart-deep dark:text-coral" aria-hidden />{t("clean.noBookmarks")}
            </p>
          ) : (
            <>
              {maxLevel(marks) > 1 && (
                <fieldset>
                  <legend className="font-display text-xl font-semibold mb-3">{t("clean.level")}</legend>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: maxLevel(marks) }, (_, k) => k + 1).map((l) => (
                      <label key={l} className={pill(level === l)}>
                        <input type="radio" name="level" className="sr-only" checked={level === l} onChange={() => { setLevel(l); clearResult(); }} />{t("clean.levelN", { n: l })}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-ink/70 dark:text-white/65">{t("clean.levelHint")}</p>
                </fieldset>
              )}
              <section aria-labelledby="cl-files">
                <h2 id="cl-files" className="font-display text-xl font-semibold">{t("clean.files", { count: ranges.length })}</h2>
                <ol className="mt-3 divide-y divide-ink/10 dark:divide-white/10 rounded-[20px] glass" data-testid="chapter-list">
                  {ranges.map((r, i) => (
                    <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3">
                      <span className="min-w-0 break-all font-medium" dir="auto">{names[i]}</span>
                      <span className="text-sm text-ink/65 dark:text-white/60 tabular-nums">{r.title === null ? `${t("clean.front")} · ` : ""}{t("clean.range", { from: r.start + 1, to: r.end + 1 })}</span>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          ))}

          <div className="flex flex-wrap items-center gap-4" aria-live="polite">
            {result ? (
              <a href={result.url} download={result.name} className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: result.name })}
              </a>
            ) : canRun ? (
              <button type="button" onClick={run} disabled={busy}
                className="btn-glow inline-flex items-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-70">
                {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{runLabel}
              </button>
            ) : null}
          </div>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
        </>
      )}
    </div>
  );
}

/** A page thumbnail that is either kept or marked for removal (dimmed, slashed). */
function Cell({ i, src, gone, onToggle, label, tag }: { i: number; src: string; gone: boolean; onToggle: (i: number) => void; label: string; tag: string }) {
  return (
    <li>
      <button type="button" onClick={() => onToggle(i)} aria-pressed={!gone} aria-label={`${label}: ${tag}`} data-removed={gone || undefined}
        className={`relative w-full rounded-2xl p-2 transition-[box-shadow,background-color] ${gone ? "bg-heart/12 ring-2 ring-heart" : "bg-white/70 dark:bg-night-2/60 ring-1 ring-ink/10 dark:ring-white/15 hover:ring-heart/60"}`}>
        <span className="relative block aspect-[3/4] overflow-hidden rounded-lg bg-white shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className={`size-full object-contain transition-opacity ${gone ? "opacity-30" : ""}`} />
          {gone && <span aria-hidden className="absolute inset-0 grid place-items-center"><span className="h-1 w-3/4 rotate-[-30deg] rounded-full bg-heart" /></span>}
        </span>
        <span className="mt-2 flex items-center justify-between gap-1 text-xs font-semibold">
          <span className="tabular-nums text-sm">{i + 1}</span>
          <span className={`inline-flex items-center gap-1 ${gone ? "text-heart-deep dark:text-coral" : "text-ink/60 dark:text-white/60"}`}>{!gone && <Check className="size-3.5" strokeWidth={3} aria-hidden />}{tag}</span>
        </span>
      </button>
    </li>
  );
}
