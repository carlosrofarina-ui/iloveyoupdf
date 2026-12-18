"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, FileUp, Loader2, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import { getTool } from "@/lib/tools";
import { mdDocument, type MdFont, type PageSize } from "@/lib/convert/md";
import { decodeCsv } from "@/lib/convert/csv";
import { postTool } from "@/lib/upload";
import { recordOperation } from "@/lib/operations-client";
import { takeHandoff } from "@/lib/handoff";
import { FieldInput } from "./ToolRunner";

const tool = getTool("markdown-to-pdf")!;
const MAX_CHARS = 2_000_000;

/** Throws unless the bytes load as a PDF with at least one page. */
export async function assertPdf(blob: Blob): Promise<number> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(new Uint8Array(await blob.arrayBuffer()), { updateMetadata: false });
  const n = doc.getPageCount();
  if (n < 1) throw new Error("empty pdf");
  return n;
}

/** Markdown → PDF: paste or open a .md, live preview (same HTML as the PDF), the PDF is rendered by Stirling. */
export default function MdPdfTool() {
  const t = useTranslations();
  const [md, setMd] = useState("");
  const [name, setName] = useState("documento");
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(tool.fields.map((f) => [f.name, f.default ?? ""])));
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; name: string } | null>(null);
  const [debounced, setDebounced] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { const id = setTimeout(() => setDebounced(md), 180); return () => clearTimeout(id); }, [md]);
  const doc = useMemo(() => mdDocument(debounced || t("convert.md.sample"), values.font as MdFont, values.pageSize as PageSize), [debounced, values, t]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const open = async (f: File) => {
    setError(null);
    if (!/\.(md|markdown|txt)$/i.test(f.name) || f.size > MAX_CHARS * 2) return setError(t("errors.wrong_type", { name: f.name }));
    setMd(decodeCsv(new Uint8Array(await f.arrayBuffer())).text.slice(0, MAX_CHARS));
    setName(f.name.replace(/\.[^.]+$/, "") || "documento");
  };
  useEffect(() => {
    const handed = takeHandoff();
    if (handed[0]) void open(handed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generate = async () => {
    if (!md.trim()) return setError(t("convert.md.empty"));
    setBusy(true); setError(null); setPct(0);
    const form = new FormData();
    form.append("fileInput", new File([md], `${name}.md`, { type: "text/markdown" }));
    for (const [k, v] of Object.entries(values)) form.append(k, v);
    const res = await postTool(tool.id, form, setPct, `${name}.pdf`);
    try {
      if (!res.ok) throw new Error(res.code);
      await assertPdf(res.blob);
      setResult({ url: URL.createObjectURL(res.blob), name: res.name });
      void recordOperation({ tool: tool.id, fileNames: [`${name}.md`], options: values, inputSize: md.length, outputSize: res.blob.size, status: "succeeded" });
    } catch (e) {
      const code = (e as Error).message;
      setError(t(`errors.${t.has(`errors.${code}`) ? code : "invalid_output"}`, { mb: 100, name }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-10 pb-16 flex flex-col gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass rounded-[24px] p-4 sm:p-5 flex flex-col gap-3" aria-labelledby="md-src-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="md-src-h" className="font-display text-xl font-bold">{t("convert.md.source")}</h2>
            <button type="button" onClick={() => input.current?.click()}
              className="inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold hover:border-heart">
              <FileUp className="size-4" aria-hidden /> {t("convert.md.open")}
            </button>
            <input ref={input} type="file" accept={tool.accept} className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
              onChange={(e) => { if (e.target.files?.[0]) void open(e.target.files[0]); e.target.value = ""; }} />
          </div>
          <label htmlFor="md-text" className="sr-only">{t("convert.md.source")}</label>
          <textarea id="md-text" value={md} onChange={(e) => setMd(e.target.value.slice(0, MAX_CHARS))} dir="auto" spellCheck
            placeholder={t("convert.md.placeholder")} data-testid="md-input"
            className="min-h-[24rem] lg:min-h-[32rem] flex-1 w-full resize-y rounded-2xl border-2 border-ink/15 dark:border-white/20 bg-white/70 dark:bg-night p-4 font-mono text-sm leading-relaxed outline-none focus:border-heart" />
          <div className="grid gap-4 sm:grid-cols-2">
            {tool.fields.map((f) => <FieldInput key={f.name} field={f} value={values[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />)}
          </div>
        </section>
        <section className="flex flex-col gap-3" aria-labelledby="md-prev-h">
          <h2 id="md-prev-h" className="font-display text-xl font-bold inline-flex items-center gap-2">
            <Sparkles className="size-5 text-heart" aria-hidden /> {t("convert.md.preview")}
          </h2>
          {/* sandbox without allow-scripts: the preview can never run code, and it is the same HTML the PDF is made from */}
          <iframe title={t("convert.md.preview")} sandbox="" srcDoc={doc} data-testid="md-preview-frame"
            className={`w-full flex-1 min-h-[32rem] rounded-[18px] bg-white shadow-[0_20px_50px_-24px_rgb(27_37_57/.45)] ring-1 ring-ink/10 ${values.pageSize === "Letter" ? "aspect-[8.5/11]" : "aspect-[210/297]"}`} />
          <p className="text-sm text-ink/70 dark:text-white/65 inline-flex gap-2"><ShieldCheck className="size-4 shrink-0 mt-0.5 text-heart-deep dark:text-coral" aria-hidden /> {t("convert.md.safe")}</p>
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {result ? (
          <>
            <a href={result.url} download={result.name} className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all" data-testid="download">
              <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: result.name })}
            </a>
            <button type="button" onClick={() => setResult(null)} className="inline-flex items-center gap-2 font-semibold underline underline-offset-4"><RotateCcw className="size-4" aria-hidden /> {t("convert.md.edit")}</button>
          </>
        ) : (
          <button type="button" onClick={generate} disabled={busy || !md.trim()} data-testid="generate"
            className="inline-flex items-center gap-3 rounded-full hero-wash text-white px-7 py-4 text-lg font-semibold shadow-lg disabled:opacity-50">
            {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Download className="size-5" aria-hidden />}
            {busy ? (pct < 100 ? t("tool.uploading", { pct }) : t("tool.processing")) : t("convert.generate")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}
      <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.remote")}</p>
    </div>
  );
}
