"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Download, FileUp, Loader2, RotateCcw, ShieldCheck, Sparkles } from "lucide-react";
import { CATEGORIES, STIRLING_FIELD, type Category, type Report } from "@/lib/sanitize";
import { download } from "@/lib/invoice/browser";
import { takeHandoff } from "@/lib/handoff";
import { recordOperation } from "@/lib/operations-client";

type Phase = "idle" | "analyzing" | "ready" | "running" | "done";
const isPdf = (f: File) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);

/** Sanitizar PDF: inventory → options → Stirling + local pass → before/after report and a validated download. */
export default function SanitizeTool({ maxMb }: { maxMb: number }) {
  const t = useTranslations("sanitize");
  const te = useTranslations("errors");
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [before, setBefore] = useState<Report | null>(null);
  const [after, setAfter] = useState<Report | null>(null);
  const [opts, setOpts] = useState<Record<Category, boolean>>(() => Object.fromEntries(CATEGORIES.map((c) => [c, true])) as Record<Category, boolean>);
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; pagesOk: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const pick = useCallback(async (files: File[]) => {
    const f = files[0];
    setError(null); setAfter(null); setResult(null);
    if (!f) return;
    if (!isPdf(f)) return setError(te("wrong_type", { name: f.name }));
    if (f.size > maxMb * 1024 * 1024) return setError(te("too_large", { mb: maxMb, name: f.name }));
    setFile(f); setPhase("analyzing");
    try {
      const { analyzePdf } = await import("@/lib/sanitize");
      setBefore(await analyzePdf(new Uint8Array(await f.arrayBuffer())));
      setPhase("ready");
    } catch {
      setError(t("unreadable")); setPhase("idle"); setFile(null);
    }
  }, [maxMb, t, te]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) void pick(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async () => {
    if (!file || !before) return;
    setPhase("running"); setError(null);
    try {
      const lib = await import("@/lib/sanitize");
      let bytes = new Uint8Array(await file.arrayBuffer());
      if (opts.hidden) bytes = new Uint8Array((await lib.removeHiddenAnnots(bytes)).bytes);
      const form = new FormData();
      form.append("fileInput", new Blob([bytes as BlobPart], { type: "application/pdf" }), file.name);
      for (const c of CATEGORIES) { const k = STIRLING_FIELD[c]; if (k) form.append(k, String(opts[c])); }
      let res: Response;
      try { res = await fetch("/api/tools/sanitize-pdf", { method: "POST", body: form }); } catch { throw new Error("network"); }
      if (!res.ok) {
        const code = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? "upstream";
        throw new Error(code);
      }
      // the server already finished Stirling's output (leftover /AF attachments, orphans); check it again here
      const done = { bytes: new Uint8Array(await res.arrayBuffer()) };
      // validate before offering it: it must open, with the same number of pages
      if (!(await lib.opensOk(done.bytes))) throw new Error("upstream");
      const rep = await lib.analyzePdf(done.bytes);
      setAfter(rep);
      const name = file.name.replace(/\.pdf$/i, "") + "-sanitizado.pdf";
      setResult({ bytes: done.bytes, name, pagesOk: rep.pages === before.pages });
      setPhase("done");
      void recordOperation({ tool: "sanitize-pdf", fileNames: [file.name], options: Object.fromEntries(CATEGORIES.map((c) => [c, String(opts[c])])), inputSize: file.size, outputSize: done.bytes.length, status: "succeeded" });
    } catch (e) {
      const code = (e as Error).message;
      setError(te.has(code) ? te(code, { mb: maxMb, name: file.name }) : te("upstream"));
      setPhase("ready");
    }
  };

  const reset = () => { setFile(null); setBefore(null); setAfter(null); setResult(null); setError(null); setPhase("idle"); };
  const found = before ? CATEGORIES.reduce((s, c) => s + before.counts[c], 0) : 0;

  return (
    <section className="mt-10 pb-10 flex flex-col gap-6">
      {!file && (
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void pick([...e.dataTransfer.files]); }}
          className={`glass border-dashed rounded-[28px] p-7 sm:p-10 flex flex-col items-center text-center gap-4 transition ${over ? "border-heart ring-4 ring-heart/20" : "border-ink/20 dark:border-white/20"}`}
        >
          <span className="grid size-16 place-items-center rounded-2xl hero-wash text-white shadow-lg shadow-heart/30" aria-hidden><Sparkles className="size-8" /></span>
          <p className="font-display text-xl font-extrabold text-ink dark:text-white">{t("drop")}</p>
          <p className="text-sm text-ink/70 dark:text-white/65 max-w-[52ch]">{t("accepts", { mb: maxMb })}</p>
          <button type="button" onClick={() => input.current?.click()} className="inline-flex items-center gap-2 rounded-full hero-wash px-6 py-3 font-semibold text-white shadow-md shadow-heart/30 hover:brightness-105">
            <FileUp className="size-5" aria-hidden /> {t("choose")}
          </button>
        </div>
      )}
      <input ref={input} type="file" hidden accept="application/pdf,.pdf" data-testid="sanitize-input"
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void pick(f); }} />

      {phase === "analyzing" && <p className="flex items-center gap-2 text-ink/75 dark:text-white/70" aria-live="polite"><Loader2 className="size-5 animate-spin" aria-hidden /> {t("analyzing")}</p>}

      {error && <p className="flex items-start gap-2 rounded-xl px-4 py-2.5 text-sm bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-100" role="alert"><AlertTriangle className="size-4 mt-0.5 shrink-0" aria-hidden /> {error}</p>}

      {file && before && (
        <div className="glass rounded-[28px] p-5 sm:p-7 flex flex-col gap-5 reveal-in">
          <div className="flex flex-wrap items-center gap-3">
            <div className="me-auto min-w-0">
              <p className="font-display text-lg font-extrabold text-ink dark:text-white break-all">{file.name}</p>
              <p className="text-sm text-ink/70 dark:text-white/65" data-testid="sanitize-found">{found ? t("found", { count: found, pages: before.pages }) : t("nothing", { pages: before.pages })}</p>
            </div>
            <button type="button" onClick={reset} className="inline-flex items-center gap-2 rounded-full border border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold text-ink/80 dark:text-white/80">
              <RotateCcw className="size-4" aria-hidden /> {t("other")}
            </button>
          </div>

          <div className="overflow-x-auto -mx-1">
            <table className="w-full min-w-[34rem] text-sm" data-testid="sanitize-report">
              <thead>
                <tr className="text-start text-xs uppercase tracking-wide text-ink/60 dark:text-white/55">
                  <th className="px-2 py-2 text-start font-semibold">{t("col.item")}</th>
                  <th className="px-2 py-2 text-end font-semibold">{t("col.before")}</th>
                  <th className="px-2 py-2 text-end font-semibold">{t("col.after")}</th>
                  <th className="px-2 py-2 text-start font-semibold">{t("col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {CATEGORIES.map((c) => {
                  const b = before.counts[c], a = after?.counts[c];
                  const status = a == null ? null : b === 0 ? "none" : a === 0 ? "removed" : opts[c] ? "left" : "kept";
                  return (
                    <tr key={c} className="border-t border-ink/10 dark:border-white/10 align-top">
                      <td className="px-2 py-3">
                        <label className="flex items-start gap-3 cursor-pointer">
                          <input type="checkbox" checked={opts[c]} disabled={phase === "running" || phase === "done"} onChange={(e) => setOpts({ ...opts, [c]: e.target.checked })}
                            className="mt-1 size-4 accent-[#FF2D46]" data-testid={`opt-${c}`} />
                          <span>
                            <span className="font-semibold text-ink dark:text-white">{t(`cat.${c}.name`)}</span>
                            <span className="block text-xs text-ink/65 dark:text-white/60">{t(`cat.${c}.hint`)}</span>
                            {before.samples[c].length > 0 && <span className="mt-1 block font-mono text-[11px] text-ink/60 dark:text-white/55 break-all" dir="ltr">{before.samples[c].join(" · ")}</span>}
                          </span>
                        </label>
                      </td>
                      <td className="px-2 py-3 text-end tabular-nums font-semibold" data-testid={`before-${c}`}>{b}</td>
                      <td className="px-2 py-3 text-end tabular-nums font-semibold" data-testid={`after-${c}`}>{a ?? "—"}</td>
                      <td className="px-2 py-3">
                        {status && (
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${status === "removed" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200" : status === "left" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" : "bg-ink/5 text-ink/70 dark:bg-white/10 dark:text-white/70"}`} data-testid={`status-${c}`}>
                            {t(`status.${status}`)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {before.hiddenLayers > 0 && <p className="text-xs text-ink/65 dark:text-white/60">{t("layers", { count: before.hiddenLayers })}</p>}

          {phase !== "done" ? (
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={run} disabled={phase === "running" || !CATEGORIES.some((c) => opts[c])}
                className="inline-flex items-center gap-2 rounded-full hero-wash px-6 py-3 font-semibold text-white shadow-md shadow-heart/30 hover:brightness-105 disabled:opacity-60" data-testid="sanitize-run">
                {phase === "running" ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />} {phase === "running" ? t("running") : t("run")}
              </button>
              <p className="flex items-start gap-2 text-xs text-ink/65 dark:text-white/60 max-w-[52ch]"><ShieldCheck className="size-4 shrink-0 text-heart" aria-hidden /> {t("privacy")}</p>
            </div>
          ) : result && (
            <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 px-5 py-4" role="status">
              <CheckCircle2 className="size-6 text-emerald-600 dark:text-emerald-400" aria-hidden />
              <p className="me-auto text-sm text-ink dark:text-white" data-testid="sanitize-valid">{result.pagesOk ? t("opens", { pages: after!.pages }) : t("pagesChanged", { before: before.pages, after: after!.pages })}</p>
              <button type="button" onClick={() => download(result.bytes as BlobPart, result.name, "application/pdf")}
                className="inline-flex items-center gap-2 rounded-full bg-[#1B2539] dark:bg-white px-5 py-2.5 font-semibold text-white dark:text-[#1B2539]" data-testid="sanitize-download">
                <Download className="size-4" aria-hidden /> {t("download")}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
