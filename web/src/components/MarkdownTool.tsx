"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, Download, FileUp, Loader2, RotateCcw } from "lucide-react";
import { loadPdfjs } from "@/lib/sign/browser";
import { extractPages } from "@/lib/markdown/extract";
import { toMarkdown } from "@/lib/markdown/convert";
import { renderMarkdown } from "@/lib/markdown/render";
import { takeHandoff } from "@/lib/handoff";
import { PhoneRelay } from "./PhoneRelay";

type View = "preview" | "source";

/** PDF → Markdown, entirely in the browser (pdf.js text + font-size heuristics). */
export default function MarkdownTool() {
  const t = useTranslations();
  const [name, setName] = useState("");
  const [md, setMd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("preview");
  const [copied, setCopied] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const convert = async (f: File) => {
    setError(null); setMd(null);
    if (!/pdf$/i.test(f.type) && !/\.pdf$/i.test(f.name)) return setError(t("errors.wrong_type", { name: f.name }));
    setBusy(true);
    try {
      const pages = await extractPages(await loadPdfjs(), new Uint8Array(await f.arrayBuffer()));
      const out = toMarkdown(pages);
      if (!out.trim()) setError(t("markdown.noText"));
      else { setMd(out); setName(f.name.replace(/\.[^.]+$/, "") + ".md"); setView("preview"); }
    } catch {
      setError(t("pagePick.badPdf"));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const handed = takeHandoff();
    if (handed[0]) convert(handed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const url = useMemo(() => (md ? URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" })) : null), [md]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const html = useMemo(() => (md ? renderMarkdown(md) : ""), [md]);

  const copy = async () => {
    if (!md) return;
    try { await navigator.clipboard.writeText(md); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ }
  };

  if (md && url)
    return (
      <section className="mt-10 pb-16 flex flex-col gap-5 reveal-in" aria-live="polite">
        <div className="flex flex-wrap items-center gap-3">
          <a href={url} download={name} className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
            <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: name })}
          </a>
          <button type="button" onClick={copy} className="inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 py-3 font-semibold hover:border-heart">
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? t("markdown.copied") : t("markdown.copy")}
          </button>
          <button type="button" onClick={() => setMd(null)} className="inline-flex items-center gap-2 font-semibold underline underline-offset-4"><RotateCcw className="size-4" aria-hidden /> {t("tool.again")}</button>
        </div>
        <div role="tablist" aria-label={t("markdown.view")} className="inline-flex self-start rounded-full bg-blush/70 dark:bg-night-2 p-1">
          {(["preview", "source"] as const).map((v) => (
            <button key={v} role="tab" type="button" aria-selected={view === v} aria-controls="md-panel" onClick={() => setView(v)}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition-colors ${view === v ? "bg-white dark:bg-night text-heart-deep dark:text-coral shadow" : ""}`}>
              {t(`markdown.${v}`)}
            </button>
          ))}
        </div>
        <div id="md-panel" role="tabpanel" className="glass rounded-[24px] p-6 sm:p-8 max-h-[70vh] overflow-auto">
          {view === "preview"
            ? <article className="md-preview" data-testid="md-preview" dangerouslySetInnerHTML={{ __html: html }} />
            : <pre className="whitespace-pre-wrap break-words text-sm font-mono" data-testid="md-source" dir="auto">{md}</pre>}
        </div>
      </section>
    );

  return (
    <div className="mt-10 flex flex-col gap-6 pb-16">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) convert(e.dataTransfer.files[0]); }}
        className={`glass rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-[colors,transform] ${over ? "border-heart bg-blush dark:bg-night-2 scale-[1.01]" : "border-ink/25 dark:border-white/25"}`}>
        {busy ? <Loader2 className="mx-auto size-10 animate-spin text-heart" aria-hidden /> : <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />}
        <p className="mt-3 font-display text-2xl font-semibold" role={busy ? "status" : undefined}>{busy ? t("tool.processing") : t("tool.drop", { what: t("tool.dropOne") })}</p>
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">{t("tool.choose")}</button>
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("markdown.hint")}</p>
        <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
          onChange={(e) => { if (e.target.files?.[0]) convert(e.target.files[0]); e.target.value = ""; }} />
        <div className="flex justify-center"><PhoneRelay onFiles={(fs) => { const pdf = fs.find((f) => /pdf$/i.test(f.type)); if (pdf) convert(pdf); }} /></div>
      </div>
      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}
      <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
    </div>
  );
}
