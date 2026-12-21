"use client";
import { brandExport, loadLogo } from "@/lib/pdf-logo";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, FileSpreadsheet, FileUp, Loader2, RotateCcw } from "lucide-react";
import { getTool, accepts } from "@/lib/tools";
import { readCsv, type CsvTable, type Separator } from "@/lib/convert/csv";
import { csvToPdf, isLandscape, type Orientation } from "@/lib/convert/csvpdf";
import { recordOperation } from "@/lib/operations-client";
import { takeHandoff } from "@/lib/handoff";
import { FieldInput } from "./ToolRunner";
import { assertPdf } from "./MdPdfTool";

const tool = getTool("csv-to-pdf")!;
const SEP: Record<Separator, string> = { ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" };
const PREVIEW = 12;

/** CSV → PDF entirely in the browser (pdf-lib); the server runs the same code for the app. */
export default function CsvTool({ maxMb }: { maxMb: number }) {
  const t = useTranslations();
  const [file, setFile] = useState<File | null>(null);
  const [table, setTable] = useState<CsvTable | null>(null);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(tool.fields.map((f) => [f.name, f.default ?? ""])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ url: string; name: string; pages: number } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const open = async (f: File) => {
    setError(null); setResult(null);
    if (!accepts(tool, f.name, f.type)) return setError(t("errors.wrong_type", { name: f.name }));
    if (f.size > maxMb * 1048576) return setError(t("errors.too_large", { mb: maxMb, name: f.name }));
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (bytes.subarray(0, 65536).includes(0) && !(bytes[0] === 0xff || bytes[0] === 0xfe)) return setError(t("errors.wrong_type", { name: f.name }));
    const tb = readCsv(bytes);
    if (!tb.rows.length && !tb.header.some(Boolean)) return setError(t("convert.csv.empty"));
    setFile(f); setTable(tb);
  };
  useEffect(() => {
    const handed = takeHandoff();
    if (handed[0]) void open(handed[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generate = async () => {
    if (!table || !file) return;
    setBusy(true); setError(null);
    try {
      const base = file.name.replace(/\.[^.]+$/, "") || "tabela";
      const raw = await csvToPdf(table, { orientation: values.orientation as Orientation, monospace: values.monospace === "true" }, base);
      const bytes = await brandExport(raw, await loadLogo());
      const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
      const pages = await assertPdf(blob);
      setResult({ url: URL.createObjectURL(blob), name: `${base}.pdf`, pages });
      void recordOperation({ tool: tool.id, fileNames: [file.name], options: values, inputSize: file.size, outputSize: blob.size, status: "succeeded" });
    } catch {
      setError(t("errors.invalid_output"));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setFile(null); setTable(null); setResult(null); setError(null); };
  const land = table ? isLandscape(table.columns, values.orientation as Orientation) : false;

  if (!table || !file)
    return (
      <div className="mt-10 flex flex-col gap-6 pb-16">
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files[0]) void open(e.dataTransfer.files[0]); }}
          className={`glass rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-[colors,transform] ${over ? "border-heart bg-blush dark:bg-night-2 scale-[1.01]" : "border-ink/25 dark:border-white/25"}`}>
          <FileSpreadsheet className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
          <p className="mt-3 font-display text-2xl font-semibold">{t("convert.csv.drop")}</p>
          <button type="button" onClick={() => input.current?.click()} className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">
            <FileUp className="inline size-4 me-2" aria-hidden />{t("tool.choose")}
          </button>
          <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("convert.csv.hint")}</p>
          <input ref={input} type="file" accept={tool.accept} className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
            onChange={(e) => { if (e.target.files?.[0]) void open(e.target.files[0]); e.target.value = ""; }} />
        </div>
        {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}
        <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
      </div>
    );

  return (
    <div className="mt-10 pb-16 flex flex-col gap-6 reveal-in">
      <div className="glass rounded-[24px] p-5 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-semibold break-all">{file.name}</p>
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 text-sm font-semibold underline underline-offset-4"><RotateCcw className="size-4" aria-hidden /> {t("convert.csv.change")}</button>
        </div>
        <dl className="flex flex-wrap gap-2 text-sm" data-testid="csv-detected">
          {[
            [t("convert.csv.encoding"), table.encoding.toUpperCase()],
            [t("convert.csv.separator"), t(`convert.csv.sep.${SEP[table.separator]}`)],
            [t("convert.csv.size"), t("convert.csv.dims", { rows: table.rows.length, cols: table.columns })],
            [t("fields.orientation.label"), land ? t("fields.orientation.landscape") : t("fields.orientation.portrait")],
          ].map(([k, v]) => (
            <div key={k} className="rounded-full bg-blush/70 dark:bg-night-2 px-3 py-1.5"><dt className="inline text-ink/65 dark:text-white/60">{k}: </dt><dd className="inline font-semibold">{v}</dd></div>
          ))}
        </dl>
        <div className="overflow-auto max-h-80 rounded-2xl ring-1 ring-ink/10 dark:ring-white/15 bg-white dark:bg-night" data-testid="csv-preview">
          <table className={`min-w-full text-sm ${values.monospace === "true" ? "font-mono" : ""}`}>
            <thead className="sticky top-0 bg-[#FFF0F2] dark:bg-night-2 text-ink dark:text-white">
              <tr>{table.header.map((h, i) => <th key={i} scope="col" className="px-3 py-2 text-start font-semibold whitespace-nowrap border-b-2 border-heart/60" dir="auto">{h}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.slice(0, PREVIEW).map((r, i) => (
                <tr key={i} className="odd:bg-transparent even:bg-ink/[.03] dark:even:bg-white/[.04]">
                  {r.map((c, j) => <td key={j} className="px-3 py-1.5 whitespace-nowrap max-w-[18rem] truncate" dir="auto">{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {table.rows.length > PREVIEW && <p className="text-sm text-ink/65 dark:text-white/60">{t("convert.csv.previewNote", { count: PREVIEW })}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          {tool.fields.map((f) => <FieldInput key={f.name} field={f} value={values[f.name]} onChange={(v) => { setValues((s) => ({ ...s, [f.name]: v })); setResult(null); }} />)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        {result ? (
          <>
            <a href={result.url} download={result.name} data-testid="download"
              className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
              <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: result.name })}
            </a>
            <span className="text-sm text-ink/70 dark:text-white/65">{t("convert.pages", { count: result.pages })}</span>
          </>
        ) : (
          <button type="button" onClick={generate} disabled={busy} data-testid="generate"
            className="inline-flex items-center gap-3 rounded-full hero-wash text-white px-7 py-4 text-lg font-semibold shadow-lg disabled:opacity-50">
            {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Download className="size-5" aria-hidden />}
            {busy ? t("tool.processing") : t("convert.generate")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}
      <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.local")}</p>
    </div>
  );
}
