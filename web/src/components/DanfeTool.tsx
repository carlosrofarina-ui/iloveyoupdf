"use client";
import { brandExport, loadLogo } from "@/lib/pdf-logo";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Download, FileArchive, FileCode2, FileUp, Info, Loader2, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { parseNfeXml, type DanfeError, type DanfeWarning } from "@/lib/danfe/nfe-xml";
import { danfeName, money } from "@/lib/danfe/render";
import { zipStore } from "@/lib/invoice/export";
import { download } from "@/lib/invoice/browser";
import { takeHandoff } from "@/lib/handoff";
import { recordOperation } from "@/lib/operations-client";
import { formatKey } from "@/lib/invoice/nfe";

type Entry =
  | { id: string; file: string; ok: true; kind: "55" | "65"; number: string; series: string; total: string; key: string; warnings: DanfeWarning[]; pdf: Uint8Array; name: string; pages: number }
  | { id: string; file: string; ok: false; error: DanfeError | "read" | "render" };

const MAX = 50;
const MAX_BYTES = 5 * 1024 * 1024;

/** Reads the XML bytes in the encoding its declaration names (UTF-8 by default; ISO-8859-1 is common in old exports). */
export function decodeXml(buf: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(buf.subarray(0, 200));
  const enc = /encoding=["']([\w-]+)["']/i.exec(head)?.[1]?.toLowerCase();
  try { return new TextDecoder(enc && enc !== "utf-8" ? enc : "utf-8", { fatal: !enc || enc === "utf-8" }).decode(buf); }
  catch { return new TextDecoder("latin1").decode(buf); }
}

/** XML da NF-e/NFC-e → DANFE PDF, one per note, all in the browser; many notes → one ZIP. */
export default function DanfeTool() {
  const t = useTranslations("danfe");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const run = useCallback(async (files: File[]) => {
    setNote(null);
    const xmls = files.filter((f) => /xml$/i.test(f.type) || /\.xml$/i.test(f.name));
    if (xmls.length < files.length) setNote(t("onlyXml"));
    if (xmls.length > MAX) { setNote(t("tooMany", { max: MAX })); xmls.length = MAX; }
    const { renderDanfe } = await import("@/lib/danfe/render");
    const { PDFDocument } = await import("pdf-lib");
    const out: Entry[] = [];
    for (const f of xmls) {
      setBusy(f.name);
      const id = `${f.name}-${f.size}-${f.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
      if (f.size > MAX_BYTES) { out.push({ id, file: f.name, ok: false, error: "read" }); continue; }
      let src: string;
      try { src = decodeXml(new Uint8Array(await f.arrayBuffer())); } catch { out.push({ id, file: f.name, ok: false, error: "read" }); continue; }
      const r = parseNfeXml(src);
      if (!r.ok) { out.push({ id, file: f.name, ok: false, error: r.error }); continue; }
      try {
        const pdf = await brandExport(await renderDanfe(r.danfe), await loadLogo(), true);
        // validate the output before offering it: it must open and have pages
        const pages = (await PDFDocument.load(pdf)).getPageCount();
        if (!pages) throw new Error("empty");
        const d = r.danfe;
        out.push({ id, file: f.name, ok: true, kind: d.model, number: d.number, series: d.series, total: d.totals.vNF, key: d.key, warnings: d.warnings, pdf, name: danfeName(d), pages });
      } catch { out.push({ id, file: f.name, ok: false, error: "render" }); }
    }
    setBusy(null);
    setEntries((cur) => [...cur, ...out]);
    const good = out.filter((e) => e.ok).length;
    if (out.length) void recordOperation({ tool: "xml-to-danfe", fileNames: [], options: {}, inputSize: 0, outputSize: 0, status: good === out.length ? "succeeded" : good ? "partial" : "failed" });
  }, [t]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) void run(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ok = entries.filter((e): e is Extract<Entry, { ok: true }> => e.ok);
  const zip = () => {
    const seen = new Map<string, number>();
    const files = ok.map((e) => {
      const n = seen.get(e.name) ?? 0;
      seen.set(e.name, n + 1);
      return { name: n ? e.name.replace(/\.pdf$/, `-${n + 1}.pdf`) : e.name, data: e.pdf };
    });
    download(zipStore(files), `danfe-${new Date().toISOString().slice(0, 10)}.zip`, "application/zip");
  };

  return (
    <section className="mt-10 pb-10 flex flex-col gap-6">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void run([...e.dataTransfer.files]); }}
        className={`glass border-dashed rounded-[28px] p-7 sm:p-10 flex flex-col items-center justify-center text-center gap-4 transition ${over ? "border-heart ring-4 ring-heart/20" : "border-ink/20 dark:border-white/20"}`}
      >
        <span className="grid size-16 place-items-center rounded-2xl hero-wash text-white shadow-lg shadow-heart/30" aria-hidden>
          {busy ? <Loader2 className="size-8 animate-spin" /> : <FileCode2 className="size-8" />}
        </span>
        <p className="font-display text-xl font-extrabold text-ink dark:text-white" aria-live="polite">{busy ? t("reading", { name: busy }) : t("drop")}</p>
        <p className="text-sm text-ink/70 dark:text-white/65 max-w-[52ch]">{t("accepts", { max: MAX })}</p>
        <button type="button" onClick={() => input.current?.click()} disabled={!!busy}
          className="inline-flex items-center gap-2 rounded-full hero-wash px-6 py-3 font-semibold text-white shadow-md shadow-heart/30 hover:brightness-105 disabled:opacity-60">
          <FileUp className="size-5" aria-hidden /> {t("choose")}
        </button>
        <input ref={input} type="file" multiple hidden accept="text/xml,application/xml,.xml" data-testid="danfe-input"
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void run(f); }} />
        <p className="flex items-start gap-2 text-xs text-ink/65 dark:text-white/60 max-w-[60ch] text-start">
          <ShieldCheck className="size-4 shrink-0 text-heart" aria-hidden /> {t("local")}
        </p>
      </div>

      <p className="flex items-start gap-3 rounded-2xl bg-[#FFE3E7] dark:bg-heart/15 text-[#1B2539] dark:text-white/85 px-5 py-3 text-sm" data-testid="danfe-disclaimer">
        <Info className="size-5 shrink-0 text-heart-deep dark:text-coral" aria-hidden /> <span>{t("disclaimer")}</span>
      </p>

      {note && <p className="flex items-start gap-2 rounded-xl px-4 py-2.5 text-sm bg-ink/5 text-ink/80 dark:bg-white/10 dark:text-white/80" role="status"><AlertTriangle className="size-4 mt-0.5 shrink-0" aria-hidden /> {note}</p>}

      {entries.length > 0 && (
        <div className="flex flex-col gap-4 reveal-in">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-xl font-extrabold text-ink dark:text-white me-auto" data-testid="danfe-count">{t("ready", { count: ok.length, total: entries.length })}</h2>
            {ok.length > 1 && (
              <button type="button" onClick={zip} className="inline-flex items-center gap-2 rounded-full hero-wash px-5 py-2.5 font-semibold text-white shadow-md shadow-heart/25">
                <FileArchive className="size-4" aria-hidden /> {t("zip", { count: ok.length })}
              </button>
            )}
            <button type="button" onClick={() => setEntries([])} className="inline-flex items-center gap-2 rounded-full border border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold text-ink/80 dark:text-white/80">
              <Trash2 className="size-4" aria-hidden /> {t("clear")}
            </button>
          </div>
          <ul className="flex flex-col gap-3" data-testid="danfe-list">
            {entries.map((e) => (
              <li key={e.id} className={`glass rounded-2xl p-4 sm:p-5 flex flex-wrap items-center gap-4 ${e.ok ? "" : "border-rose-300 dark:border-rose-800"}`}>
                {e.ok ? <CheckCircle2 className="size-6 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /> : <XCircle className="size-6 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden />}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink dark:text-white break-all">{e.file}</p>
                  {e.ok ? (
                    <>
                      <p className="text-sm text-ink/75 dark:text-white/70">
                        {t("summary", { kind: e.kind === "65" ? "NFC-e" : "NF-e", number: e.number, series: e.series, total: money(e.total), pages: e.pages })}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-ink/60 dark:text-white/55 break-all" dir="ltr">{formatKey(e.key)}</p>
                      {e.warnings.map((w) => (
                        <p key={w} className="mt-1 inline-flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300 me-3"><AlertTriangle className="size-3.5 mt-0.5 shrink-0" aria-hidden /> {t(`warn.${w}`)}</p>
                      ))}
                    </>
                  ) : (
                    <p className="text-sm text-rose-800 dark:text-rose-200" role="alert">{t(`err.${e.error}`)}</p>
                  )}
                </div>
                {e.ok && (
                  <button type="button" onClick={() => download(e.pdf as BlobPart, e.name, "application/pdf")}
                    className="inline-flex items-center gap-2 rounded-full bg-[#1B2539] dark:bg-white px-5 py-2.5 font-semibold text-white dark:text-[#1B2539]">
                    <Download className="size-4" aria-hidden /> {t("download")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
