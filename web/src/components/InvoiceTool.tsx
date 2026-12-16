"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle, Barcode, Camera, Check, ClipboardCopy, FileSpreadsheet, FileText, FileUp, Loader2, Pencil, Plus,
  QrCode, ScanText, ShieldCheck, Trash2, Type, X,
} from "lucide-react";
import { COLUMNS, rowFromTyped, rowsFromEvidence, toSheet, type Cell, type Column, type InvoiceRow, type Source } from "@/lib/invoice/model";
import { toCsv, toTsv, toXlsx } from "@/lib/invoice/export";
import { barcodeDetector, download, ocrText, readImage, readPdf, toCodes } from "@/lib/invoice/browser";
import { takeHandoff } from "@/lib/handoff";
import { recordOperation } from "@/lib/operations-client";

const SOURCE_ICON: Record<Source, typeof Barcode> = { barcode: Barcode, qr: QrCode, text: Type, ocr: ScanText, manual: Pencil };
const isPdf = (f: File) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name);
const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name);
/** Dedupe key: the code itself (key or barcode digits). */
const docKey = (r: InvoiceRow) => (r.cells.key?.value ?? "").replace(/\s/g, "") || r.id;
const WIDE: Partial<Record<Column, string>> = { issuerDoc: "min-w-[12.5rem]", recipientDoc: "min-w-[12.5rem]", date: "min-w-[9.5rem]", dueDate: "min-w-[9.5rem]", key: "min-w-[25rem]", line: "min-w-[27rem]", issuer: "min-w-[16rem]", bank: "min-w-[12rem]", type: "min-w-[9rem]" };

/** "Notas e boletos": NF-e/NFC-e and boletos → editable table → CSV/XLSX, all in the browser. */
export default function InvoiceTool() {
  const t = useTranslations("invoice");
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<{ kind: "error" | "info"; text: string }[]>([]);
  const [typed, setTyped] = useState("");
  const [ocr, setOcr] = useState(false);
  const [over, setOver] = useState(false);
  const [camera, setCamera] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { barcodeDetector().then((d) => setCanScan(!!d)); }, []);

  /** Adds rows, skipping documents already in the table; returns how many were new. */
  const rowsRef = useRef<InvoiceRow[]>([]);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const add = useCallback((incoming: InvoiceRow[]) => {
    const seen = new Set(rowsRef.current.map(docKey));
    const fresh = incoming.filter((r) => { const k = docKey(r); if (seen.has(k)) return false; seen.add(k); return true; });
    if (fresh.length) {
      rowsRef.current = [...rowsRef.current, ...fresh];
      setRows(rowsRef.current);
    }
    return fresh.length;
  }, []);

  const readFiles = useCallback(async (files: File[]) => {
    const out: typeof notes = [];
    let found = 0;
    for (const f of files) {
      if (!isPdf(f) && !isImage(f)) { out.push({ kind: "error", text: t("badFile", { name: f.name }) }); continue; }
      setBusy(f.name);
      try {
        const ev = isPdf(f) ? await readPdf(new Uint8Array(await f.arrayBuffer())) : await readImage(f);
        let got = rowsFromEvidence(ev, f.name);
        // OCR only on request, and only when the file gave nothing validated
        if (ocr && !got.some((r) => r.valid)) {
          try {
            const text = await ocrText(f);
            got = rowsFromEvidence({ codes: ev.codes, text, textSource: "ocr" }, f.name);
          } catch { out.push({ kind: "error", text: t("ocrFailed", { name: f.name }) }); }
        }
        if (!got.length) out.push({ kind: "info", text: t(ocr || isPdf(f) ? "noneFound" : "noneFoundTryOcr", { name: f.name }) });
        found += got.length;
        add(got);
      } catch {
        out.push({ kind: "error", text: t("unreadable", { name: f.name }) });
      }
    }
    setBusy(null);
    setNotes(out);
    if (found) void recordOperation({ tool: "invoice-reader", fileNames: [], options: {}, inputSize: 0, outputSize: 0, status: out.some((n) => n.kind === "error") ? "partial" : "succeeded" });
  }, [add, ocr, t]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) void readFiles(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addTyped = () => {
    const parts = typed.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const errs: typeof notes = [];
    const ok: InvoiceRow[] = [];
    const left: string[] = [];
    for (const p of parts) {
      const r = rowFromTyped(p, t("typedOrigin"));
      if ("error" in r) { errs.push({ kind: "error", text: t(`err.${r.error}`, { code: p.length > 24 ? p.slice(0, 24) + "…" : p }) }); left.push(p); }
      else ok.push(r);
    }
    const n = add(ok);
    if (ok.length > n) errs.push({ kind: "info", text: t("duplicate") });
    setNotes(errs);
    setTyped(left.join("\n"));
  };

  const edit = (id: string, col: Column, value: string) =>
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, cells: { ...r.cells, [col]: { value, source: "manual", confidence: "high" } satisfies Cell } } : r)));
  const confirm = (id: string, col: Column) =>
    setRows((cur) => cur.map((r) => (r.id === id && r.cells[col] ? { ...r, cells: { ...r.cells, [col]: { ...r.cells[col]!, confidence: "high" } } } : r)));

  const labels = Object.fromEntries([...COLUMNS, "origin"].map((c) => [c, t(`col.${c}`)])) as Record<Column | "origin", string>;
  const sheet = () => {
    const s = toSheet(rows, labels);
    const si = COLUMNS.indexOf("status");
    s.rows.forEach((r) => { r[si] = t(`status.${r[si] === "ok" ? "ok" : "check"}`); });
    return s;
  };
  const stamp = () => new Date().toISOString().slice(0, 10);
  const lowCount = rows.reduce((n, r) => n + Object.values(r.cells).filter((c) => c?.confidence === "low").length, 0);

  const copy = async () => {
    try { await navigator.clipboard.writeText(toTsv(sheet())); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* blocked */ }
  };

  return (
    <section className="mt-10 pb-10 flex flex-col gap-6">
      <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
        <div
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void readFiles([...e.dataTransfer.files]); }}
          className={`glass border-dashed rounded-[28px] p-7 sm:p-9 flex flex-col items-center justify-center text-center gap-4 transition ${over ? "border-heart ring-4 ring-heart/20" : "border-ink/20 dark:border-white/20"}`}
        >
          <span className="grid size-16 place-items-center rounded-2xl hero-wash text-white shadow-lg shadow-heart/30" aria-hidden>
            {busy ? <Loader2 className="size-8 animate-spin" /> : <FileUp className="size-8" />}
          </span>
          <p className="font-display text-xl font-extrabold text-ink dark:text-white">{busy ? t("reading", { name: busy }) : t("drop")}</p>
          <p className="text-sm text-ink/70 dark:text-white/65 max-w-[46ch]">{t("accepts")}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <button type="button" onClick={() => input.current?.click()} disabled={!!busy}
              className="inline-flex items-center gap-2 rounded-full hero-wash px-6 py-3 font-semibold text-white shadow-md shadow-heart/30 hover:brightness-105 disabled:opacity-60">
              <FileUp className="size-5" aria-hidden /> {t("choose")}
            </button>
            {canScan && (
              <button type="button" onClick={() => setCamera(true)} disabled={!!busy}
                className="inline-flex items-center gap-2 rounded-full border-2 border-heart/70 px-6 py-3 font-semibold text-heart-deep dark:text-coral hover:bg-heart/10">
                <Camera className="size-5" aria-hidden /> {t("camera")}
              </button>
            )}
          </div>
          <input ref={input} type="file" multiple hidden accept="application/pdf,.pdf,image/*" data-testid="invoice-input"
            onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void readFiles(f); }} />
          <label className="mt-1 inline-flex items-start gap-2 text-sm text-ink/80 dark:text-white/75 text-start max-w-[48ch]">
            <input type="checkbox" checked={ocr} onChange={(e) => setOcr(e.target.checked)} className="mt-1 accent-[#FF2D46]" />
            <span><b className="font-semibold">{t("ocr")}</b> {t("ocrHint")}</span>
          </label>
        </div>

        <div className="glass rounded-[28px] p-6 sm:p-7 flex flex-col gap-3">
          <label htmlFor="inv-typed" className="font-display text-lg font-extrabold text-ink dark:text-white">{t("paste")}</label>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("pasteHint")}</p>
          <textarea id="inv-typed" value={typed} onChange={(e) => setTyped(e.target.value)} rows={4} dir="ltr"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) addTyped(); }}
            placeholder="00190.50095 40144.816069 06809.350314 3 37370000000100"
            className="w-full rounded-2xl border border-ink/15 dark:border-white/15 bg-white/70 dark:bg-white/5 px-4 py-3 font-mono text-sm text-ink dark:text-white placeholder:text-ink/35 dark:placeholder:text-white/30 focus:border-heart outline-none" />
          <button type="button" onClick={addTyped} disabled={!typed.trim()}
            className="self-start inline-flex items-center gap-2 rounded-full bg-[#1B2539] dark:bg-white px-5 py-2.5 font-semibold text-white dark:text-[#1B2539] disabled:opacity-40">
            <Plus className="size-4" aria-hidden /> {t("add")}
          </button>
          <p className="mt-auto flex items-start gap-2 text-xs text-ink/65 dark:text-white/60">
            <ShieldCheck className="size-4 shrink-0 text-heart" aria-hidden /> {t("local")}
          </p>
        </div>
      </div>

      <p className="rounded-2xl bg-[#FFE3E7] dark:bg-heart/15 text-[#1B2539] dark:text-white/85 px-5 py-3 text-sm">{t("brazil")}</p>

      {notes.length > 0 && (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {notes.map((n, i) => (
            <li key={i} className={`flex items-start gap-2 rounded-xl px-4 py-2.5 text-sm ${n.kind === "error" ? "bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-100" : "bg-ink/5 text-ink/80 dark:bg-white/10 dark:text-white/80"}`}>
              <AlertTriangle className="size-4 mt-0.5 shrink-0" aria-hidden /> {n.text}
            </li>
          ))}
        </ul>
      )}

      {rows.length === 0 ? (
        <div className="rounded-[28px] border border-ink/10 dark:border-white/10 p-10 text-center text-ink/60 dark:text-white/55">
          <FileSpreadsheet className="mx-auto size-10 text-heart/70" aria-hidden />
          <p className="mt-3">{t("empty")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-4 reveal-in">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-display text-xl font-extrabold text-ink dark:text-white me-auto" data-testid="invoice-count">{t("rows", { count: rows.length })}</h2>
            <button type="button" onClick={() => download(toXlsx(sheet(), "Notas e boletos"), `notas-boletos-${stamp()}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
              className="inline-flex items-center gap-2 rounded-full hero-wash px-5 py-2.5 font-semibold text-white shadow-md shadow-heart/25">
              <FileSpreadsheet className="size-4" aria-hidden /> {t("xlsx")}
            </button>
            <button type="button" onClick={() => download(toCsv(sheet()), `notas-boletos-${stamp()}.csv`, "text/csv;charset=utf-8")}
              className="inline-flex items-center gap-2 rounded-full border-2 border-heart/70 px-5 py-2 font-semibold text-heart-deep dark:text-coral">
              <FileText className="size-4" aria-hidden /> {t("csv")}
            </button>
            <button type="button" onClick={copy}
              className="inline-flex items-center gap-2 rounded-full border border-ink/20 dark:border-white/20 px-5 py-2 font-semibold text-ink dark:text-white">
              {copied ? <Check className="size-4" aria-hidden /> : <ClipboardCopy className="size-4" aria-hidden />} {copied ? t("copied") : t("copy")}
            </button>
            <button type="button" onClick={() => { setRows([]); setNotes([]); }}
              className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm text-ink/70 dark:text-white/65 hover:text-heart-deep">
              <Trash2 className="size-4" aria-hidden /> {t("clear")}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink/70 dark:text-white/65">
            {(Object.keys(SOURCE_ICON) as Source[]).map((s) => { const I = SOURCE_ICON[s]; return <span key={s} className="inline-flex items-center gap-1.5"><I className="size-3.5" aria-hidden /> {t(`source.${s}`)}</span>; })}
            <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded bg-amber-200 ring-2 ring-amber-400 dark:bg-amber-900" aria-hidden /> {t("lowLegend")}</span>
            {lowCount > 0 && <span className="font-semibold text-amber-700 dark:text-amber-300">{t("toCheck", { count: lowCount })}</span>}
          </div>

          <div className="overflow-x-auto rounded-[20px] border border-ink/10 dark:border-white/10 bg-white/70 dark:bg-white/[0.03]">
            <table className="min-w-full text-sm" data-testid="invoice-table">
              <thead className="bg-[#1B2539] text-white">
                <tr>
                  <th className="sticky start-0 z-10 bg-[#1B2539] px-3 py-2.5 text-start font-semibold">#</th>
                  {COLUMNS.map((c) => <th key={c} scope="col" className="px-3 py-2.5 text-start font-semibold whitespace-nowrap">{labels[c]}</th>)}
                  <th className="px-3 py-2.5 text-start font-semibold">{labels.origin}</th>
                  <th className="px-2 py-2.5"><span className="sr-only">{t("remove")}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} className="border-t border-ink/10 dark:border-white/10 align-top">
                    <td className="sticky start-0 z-10 bg-white dark:bg-[#151d2e] px-3 py-2 font-semibold text-ink/70 dark:text-white/60">{i + 1}</td>
                    {COLUMNS.map((c) => {
                      const cell = r.cells[c];
                      if (c === "status") return (
                        <td key={c} className="px-3 py-2 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${r.valid ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-100" : "bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-100"}`}>
                            {r.valid ? <Check className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden />} {t(`status.${r.valid ? "ok" : "check"}`)}
                          </span>
                        </td>
                      );
                      const Icon = cell ? SOURCE_ICON[cell.source] : null;
                      const low = cell?.confidence === "low";
                      return (
                        <td key={c} className={`px-2 py-1.5 ${WIDE[c] ?? "min-w-[8.5rem]"}`}>
                          <div className={`flex items-center gap-1 rounded-lg ${low ? "bg-amber-100 ring-2 ring-amber-400 dark:bg-amber-900/50" : ""}`}
                            title={cell ? `${t(`source.${cell.source}`)} · ${t(`conf.${cell.confidence}`)}` : undefined}>
                            {Icon && <Icon className={`size-3.5 shrink-0 ms-1.5 ${cell?.confidence === "medium" ? "text-amber-600 dark:text-amber-300" : "text-ink/45 dark:text-white/45"}`} aria-hidden />}
                            <input value={cell?.value ?? ""} onChange={(e) => edit(r.id, c, e.target.value)} aria-label={`${labels[c]} ${i + 1}`}
                              dir={c === "issuer" ? "auto" : "ltr"}
                              className={`w-full bg-transparent px-1.5 py-1 outline-none focus:ring-2 focus:ring-heart rounded ${c === "key" || c === "line" ? "font-mono text-[13px]" : ""} text-ink dark:text-white`} />
                            {low && (
                              <button type="button" onClick={() => confirm(r.id, c)} title={t("confirm")} className="me-1 rounded p-0.5 text-amber-800 dark:text-amber-200 hover:bg-amber-200/70">
                                <Check className="size-3.5" aria-hidden /><span className="sr-only">{t("confirm")}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-ink/60 dark:text-white/55 whitespace-nowrap max-w-[14rem] truncate">{r.origin}</td>
                    <td className="px-2 py-1.5">
                      <button type="button" onClick={() => setRows((cur) => cur.filter((x) => x.id !== r.id))} className="rounded-full p-1.5 text-ink/50 hover:text-heart-deep dark:text-white/50" title={t("remove")}>
                        <X className="size-4" aria-hidden /><span className="sr-only">{t("remove")}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {camera && <CameraScan onClose={() => setCamera(false)} onCodes={(codes) => add(rowsFromEvidence({ codes }, t("cameraOrigin")))} />}
    </section>
  );
}

/** Live reading with the camera: keeps scanning so a whole pile can be read in one go. */
function CameraScan({ onClose, onCodes }: { onClose: () => void; onCodes: (codes: ReturnType<typeof toCodes>) => number }) {
  const t = useTranslations("invoice");
  const video = useRef<HTMLVideoElement>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState(false);
  const seen = useRef(new Set<string>());
  const handler = useRef(onCodes);
  useEffect(() => { handler.current = onCodes; }, [onCodes]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    let timer = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 } } });
        if (stop) return;
        video.current!.srcObject = stream;
        await video.current!.play();
        const d = await barcodeDetector();
        const tick = async () => {
          if (stop || !d || !video.current) return;
          try {
            const fresh = (await d.detect(video.current)).filter((x) => !seen.current.has(x.rawValue));
            fresh.forEach((x) => seen.current.add(x.rawValue));
            if (fresh.length) {
              const n = handler.current(toCodes(fresh));
              if (n) { setCount((c) => c + n); navigator.vibrate?.(60); }
            }
          } catch { /* frame not ready */ }
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      } catch {
        setError(true);
      }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((tr) => tr.stop()); };
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-label={t("camera")} className="fixed inset-0 z-50 grid place-items-center bg-[#1B2539]/85 p-4">
      <div className="w-full max-w-xl rounded-[28px] bg-white dark:bg-[#151d2e] p-5 flex flex-col gap-4 shadow-2xl">
        <div className="flex items-center gap-3">
          <Camera className="size-5 text-heart" aria-hidden />
          <h2 className="font-display text-lg font-extrabold text-ink dark:text-white me-auto">{t("camera")}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-ink/5 dark:hover:bg-white/10" aria-label={t("closeCamera")}><X className="size-5" /></button>
        </div>
        {error ? <p className="text-rose-700 dark:text-rose-300">{t("cameraError")}</p> : (
          <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3]">
            <video ref={video} muted playsInline className="size-full object-cover" />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-heart shadow-[0_0_0_9999px_rgba(27,37,57,0.35)]" />
          </div>
        )}
        <p className="text-sm text-ink/75 dark:text-white/70">{t("cameraHint")}</p>
        <div className="flex items-center gap-3">
          <span className="font-semibold text-ink dark:text-white me-auto" aria-live="polite">{t("scanned", { count })}</span>
          <button type="button" onClick={onClose} className="rounded-full hero-wash px-5 py-2.5 font-semibold text-white">{t("done")}</button>
        </div>
      </div>
    </div>
  );
}
