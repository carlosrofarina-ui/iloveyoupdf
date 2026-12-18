"use client";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Download, FileArchive, FileUp, History, Loader2, RotateCcw, X } from "lucide-react";
import { getTool, accepts, choiceKey, type Field } from "@/lib/tools";
import { moveItem } from "@/lib/diff";
import { BATCH_CONCURRENCY, BATCH_MAX, BatchError, checkBatch, isBatchTool, runQueue, uniqueNames, type ItemState } from "@/lib/batch";
import { zip } from "@/lib/scan/zip";
import { clearDraft, loadDraft, recordOperation, saveDraft } from "@/lib/operations-client";
import { imageToJpeg, postTool } from "@/lib/upload";
import { takeHandoff } from "@/lib/handoff";
import { SignaturePad } from "./SignaturePad";
import { PhoneRelay } from "./PhoneRelay";
import { SaveToHistory } from "./account/SaveToHistory";
import { CloudImport, CloudSave } from "./account/Cloud";
import { Link } from "@/i18n/navigation";

type Result = { url: string; name: string; size?: number };
type Phase = "idle" | "uploading" | "processing" | "done";

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

export function ToolRunner({ toolId, maxMb }: { toolId: string; maxMb: number }) {
  const tool = getTool(toolId)!;
  const t = useTranslations();
  const locale = useLocale();
  const [files, setFiles] = useState<File[]>([]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(tool.fields.map((f) => [f.name, f.default ?? ""])),
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [batch, setBatch] = useState<ItemState<Result>[] | null>(null);
  const [opId, setOpId] = useState<string | null>(null);
  const [notice, setNotice] = useState<"resumed" | "draft" | null>(null);
  const [over, setOver] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const signature = useRef<(() => Promise<Blob | null>) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const batchable = isBatchTool(tool.id);
  const multi = tool.max > 1 || batchable;
  const maxFiles = batchable ? BATCH_MAX : tool.max;
  const local = tool.runner === "browser";

  const add = (list: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !accepts(tool, f.name, f.type));
    if (bad) setError(t("errors.wrong_type", { name: bad.name }));
    const ok = incoming.filter((f) => accepts(tool, f.name, f.type));
    setFiles((cur) => {
      const next = multi ? [...cur, ...ok] : ok.slice(0, 1);
      if (next.length > maxFiles) setError(t("batch.tooMany", { max: maxFiles }));
      return next.slice(0, maxFiles);
    });
  };

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) add(handed);
    if (!tool.fields.length) return;
    // "Continuar" from the history (?resume=<operation id>) wins over a local draft
    const resume = new URLSearchParams(window.location.search).get("resume");
    if (resume) {
      fetch(`/api/operations/${encodeURIComponent(resume)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { operation?: { tool: string; options: Record<string, string> } } | null) => {
          if (body?.operation?.tool !== tool.id) return;
          setValues((v) => ({ ...v, ...body.operation!.options }));
          setNotice("resumed");
        })
        .catch(() => {});
      return;
    }
    const draft = loadDraft(localStorage, tool.id);
    if (draft) { setValues((v) => ({ ...v, ...draft })); setNotice("draft"); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setValue = (name: string, v: string) =>
    setValues((s) => {
      const next = { ...s, [name]: v };
      saveDraft(localStorage, tool.id, next);
      return next;
    });
  const discardDraft = () => {
    clearDraft(localStorage, tool.id);
    setValues(Object.fromEntries(tool.fields.map((f) => [f.name, f.default ?? ""])));
    setNotice(null);
  };

  const finish = (out: Result[], status: "succeeded" | "partial" | "failed") => {
    setResults(out);
    setPhase("done");
    void recordOperation({
      tool: tool.id, fileNames: files.map((f) => f.name), options: values,
      inputSize: files.reduce((s, f) => s + f.size, 0), outputSize: out.reduce((s, r) => s + (r.size ?? 0), 0), status,
    }).then(setOpId);
  };

  useEffect(() => () => results.forEach((r) => URL.revokeObjectURL(r.url)), [results]);

  const reset = () => { setFiles([]); setResults([]); setBatch(null); setOpId(null); setPhase("idle"); setPct(0); setError(null); };
  const fail = (code: string) => { setError(t(`errors.${code}`, { mb: maxMb, name: "" })); setPhase("idle"); };

  const send = async (id: string, form: FormData, fallback: string) => {
    setPhase("uploading");
    setPct(0);
    const res = await postTool(id, form, (p) => { setPct(p); if (p >= 100) setPhase("processing"); }, fallback);
    return res;
  };

  const run = async () => {
    setError(null);
    if (files.length < tool.min) return setError(tool.min > 1 ? t("tool.needMore", { min: tool.min }) : t("errors.no_file"));
    const missing = tool.fields.some((f) => "required" in f && f.required && !values[f.name]?.trim());
    if (missing) return setError(t("errors.missing_field"));
    if (batchable && files.length > 1) return runBatch();
    const total = files.reduce((s, f) => s + f.size, 0);
    if (!local && total > maxMb * 1048576) return fail("too_large");

    if (local) {
      setPhase("processing");
      const scale = Number(values.scale ?? 1);
      const quality = Number(values.quality ?? 0.9);
      try {
        const out: Result[] = [];
        for (const f of files) {
          const blob = await imageToJpeg(f, scale, quality);
          out.push({ url: URL.createObjectURL(blob), name: `${baseName(f.name)}-${tool.id}.jpg`, size: blob.size });
        }
        finish(out, "succeeded");
      } catch {
        fail("bad_type");
      }
      return;
    }

    const form = new FormData();
    files.forEach((f) => form.append("fileInput", f, f.name));
    for (const f of tool.fields) form.append(f.name, values[f.name] ?? "");
    if (tool.runner === "sign") {
      const png = await signature.current?.();
      if (!png) return setError(t("tool.signEmpty"));
      form.append("imageFile", png, "signature.png");
    }
    const res = await send(tool.id, form, `${baseName(files[0].name)}-${tool.id}.${tool.out}`);
    if (!res.ok) return fail(res.code);
    finish([{ url: URL.createObjectURL(res.blob), name: res.name, size: res.blob.size }], "succeeded");
  };

  /** Batch: each file is its own request, BATCH_CONCURRENCY at a time; a failure does not stop the rest. */
  const runBatch = async () => {
    const bad = checkBatch(files, maxMb);
    if (bad) return setError(bad === "too_many_files" ? t("batch.tooMany", { max: BATCH_MAX }) : t("errors.too_large", { mb: maxMb, name: "" }));
    setPhase("processing");
    setBatch(files.map(() => ({ status: "queued" })));
    const states = await runQueue(files, async (f, _i, progress) => {
      const form = new FormData();
      form.append("fileInput", f, f.name);
      for (const fl of tool.fields) form.append(fl.name, values[fl.name] ?? "");
      const res = await postTool(tool.id, form, progress, `${baseName(f.name)}-${tool.id}.${tool.out}`);
      if (!res.ok) throw new BatchError(res.code);
      return { url: URL.createObjectURL(res.blob), name: res.name, size: res.blob.size } satisfies Result;
    }, {
      concurrency: BATCH_CONCURRENCY,
      onUpdate: (i, st) => setBatch((cur) => cur && cur.map((x, j) => (j === i ? st : x))),
    });
    setBatch(states);
    const ok = states.flatMap((st) => (st.status === "done" ? [st.result] : []));
    const names = uniqueNames(ok.map((r) => r.name));
    finish(ok.map((r, i) => ({ ...r, name: names[i] })), ok.length === files.length ? "succeeded" : ok.length ? "partial" : "failed");
  };

  const downloadZip = async () => {
    const entries = await Promise.all(results.map(async (r) => ({ name: r.name, data: new Uint8Array(await (await fetch(r.url)).arrayBuffer()) })));
    const url = URL.createObjectURL(new Blob([zip(entries) as BlobPart], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url; a.download = `iloveyoupdf-${tool.id}.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const busy = phase === "uploading" || phase === "processing";

  if (phase === "done") {
    return (
      <section className="mt-10 glass rounded-[28px] p-6 sm:p-8 reveal-in" aria-live="polite">
        <div className="flex items-center gap-4">
          <span className="done-check" aria-hidden>
            <svg viewBox="0 0 52 52" className="size-14"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg>
            {Array.from({ length: 10 }, (_, i) => <i key={i} style={{ "--i": i } as CSSProperties} />)}
          </span>
          <p className="font-display text-3xl font-extrabold">{batch ? t("batch.summary", { ok: results.length, total: files.length }) : t("tool.done")}</p>
        </div>
        {batch && <BatchList files={files} states={batch} maxMb={maxMb} />}
        {batch && results.length > 1 && (
          <button type="button" onClick={downloadZip} data-testid="batch-zip"
            className="mt-6 inline-flex items-center gap-3 rounded-full hero-wash text-white px-6 py-4 text-lg font-bold">
            <FileArchive className="size-5" aria-hidden /> {t("batch.zip", { count: results.length })}
          </button>
        )}
        <ul className="mt-6 flex flex-col gap-3">
          {results.map((r) => (
            <li key={r.url}>
              <a href={r.url} download={r.name}
                className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: r.name })}
              </a>
              <div className="mt-2 flex flex-wrap items-start gap-2"><SaveToHistory url={r.url} name={r.name} tool={tool.id} operationId={opId} /><CloudSave url={r.url} name={r.name} /></div>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2">
          <button type="button" onClick={reset} className="inline-flex items-center gap-2 font-semibold underline underline-offset-4">
            <RotateCcw className="size-4" aria-hidden /> {t("tool.again")}
          </button>
          {opId && <Link href="/history" className="inline-flex items-center gap-2 font-semibold underline underline-offset-4"><History className="size-4" aria-hidden /> {t("ops.title")}</Link>}
        </div>
      </section>
    );
  }

  return (
    <div className="mt-10 flex flex-col gap-8">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (dragIdx === null) add(e.dataTransfer.files); }}
        className={`glass rounded-[24px] border-2 border-dashed px-6 py-10 text-center transition-[colors,transform] ${
          over ? "border-heart bg-blush dark:bg-night-2 scale-[1.01]" : "border-ink/25 dark:border-white/25"}`}
      >
        <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
        <p className="mt-3 font-display text-2xl font-semibold">{t("tool.drop", { what: multi ? t("tool.dropMany") : t("tool.dropOne") })}</p>
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="mt-5 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-6 py-3 font-semibold hover:bg-heart-deep dark:hover:bg-blush">
          {multi ? t("tool.chooseMany") : t("tool.choose")}
        </button>
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">
          {t("tool.accepted", { types: tool.accept.split(",").filter((a) => a.startsWith(".")).join(" "), mb: maxMb })}
        </p>
        <input ref={input} type="file" accept={tool.accept} multiple={multi} className="sr-only" tabIndex={-1} aria-hidden
          data-testid="file-input" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        <div className="flex justify-center"><PhoneRelay onFiles={add} /></div>
        <div className="mt-3"><CloudImport onFile={(f) => add([f])} accept={tool.accept} locale={locale} /></div>
      </div>

      {files.length > 0 && (
        <section aria-labelledby="files-h">
          <h2 id="files-h" className="font-display text-xl font-semibold">{t("tool.files")}</h2>
          {batchable && files.length > 1 && <p className="text-sm text-ink/70 dark:text-white/65" data-testid="batch-hint">{t("batch.hint", { count: files.length, max: BATCH_MAX })}</p>}
          {tool.max > 1 && tool.id === "merge-pdf" && <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.orderHint")}</p>}
          <ol className="mt-3 flex flex-col gap-2">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} draggable={multi}
                onDragStart={() => setDragIdx(i)}
                onDragEnd={() => setDragIdx(null)}
                onDragOver={(e) => { e.preventDefault(); if (dragIdx !== null && dragIdx !== i) { setFiles((c) => moveItem(c, dragIdx, i)); setDragIdx(i); } }}
                className={`flex items-center gap-3 rounded-2xl bg-blush/70 dark:bg-night-2 px-4 py-3 ${multi ? "cursor-grab" : ""} ${dragIdx === i ? "ring-2 ring-heart" : ""}`}>
                {multi && <span className="font-display font-extrabold text-heart-deep dark:text-coral w-6 tabular-nums">{i + 1}</span>}
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium">{f.name}</span>
                  <span className="text-sm text-ink/65 dark:text-white/60">{fmtSize(f.size)}</span>
                </span>
                {multi && (
                  <>
                    <IconBtn label={t("tool.moveUp", { name: f.name })} disabled={i === 0} onClick={() => setFiles((c) => moveItem(c, i, i - 1))}><ArrowUp className="size-4" /></IconBtn>
                    <IconBtn label={t("tool.moveDown", { name: f.name })} disabled={i === files.length - 1} onClick={() => setFiles((c) => moveItem(c, i, i + 1))}><ArrowDown className="size-4" /></IconBtn>
                  </>
                )}
                <IconBtn label={t("tool.remove", { name: f.name })} onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}><X className="size-4" /></IconBtn>
              </li>
            ))}
          </ol>
        </section>
      )}

      {tool.runner === "sign" && <SignaturePad register={(fn) => (signature.current = fn)} />}

      {tool.fields.length > 0 && !(tool.id === "eml-to-pdf" && files.length && files.every((f) => /\.msg$/i.test(f.name))) && (
        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="font-display text-xl font-semibold mb-3">{t("tool.options")}</legend>
          {notice && (
            <p role="status" className="sm:col-span-2 -mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-blush dark:bg-night-2 px-4 py-2 text-sm" data-testid="options-notice">
              <History className="size-4 text-heart-deep dark:text-coral" aria-hidden />
              {notice === "resumed" ? t("ops.resumed") : t("ops.draftRestored")}
              <button type="button" onClick={discardDraft} className="font-semibold underline underline-offset-4">{t("ops.discard")}</button>
            </p>
          )}
          {tool.fields.map((f) => (
            <FieldInput key={f.name} field={f} value={values[f.name] ?? ""} onChange={(v) => setValue(f.name, v)} />
          ))}
        </fieldset>
      )}

      {error && <p role="alert" className="rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{error}</p>}

      <div className="flex flex-col gap-4">
        <button type="button" onClick={run} disabled={busy}
          className="btn-glow self-start inline-flex items-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-70">
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
          {t(`tools.${tool.id}.name`)}
        </button>
        {busy && batch && <BatchList files={files} states={batch} maxMb={maxMb} />}
        {busy && !batch && (
          <div role="status" aria-live="polite" className="flex items-center gap-4">
            <span className="sheet-run" aria-hidden><i /><i /><b /></span>
            <div className="flex-1">
            <p className="text-sm font-medium">{phase === "uploading" ? t("tool.uploading", { pct }) : t("tool.processing")}</p>
            <div className="mt-2 h-2 rounded-full bg-blush dark:bg-night-2 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={phase === "uploading" ? pct : undefined} aria-label={t("tool.processing")}>
              <div className={`h-full hero-wash bar-shine transition-[width] duration-300 ${phase === "processing" ? "w-1/3 animate-[slide_1.2s_ease-in-out_infinite]" : ""}`}
                style={phase === "uploading" ? { width: `${pct}%` } : undefined} />
            </div>
            </div>
          </div>
        )}
        {t.has(`toolNotes.${tool.id}`) && <p className="text-sm font-medium text-ink/80 dark:text-white/75" data-testid="tool-note">{t(`toolNotes.${tool.id}`)}</p>}
        <p className="text-sm text-ink/70 dark:text-white/65">{local ? t("tool.local") : t("tool.remote")}</p>
      </div>
    </div>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className="size-9 grid place-items-center rounded-full hover:bg-white dark:hover:bg-night disabled:opacity-30">
      {children}
    </button>
  );
}

export function FieldInput({ field, value, onChange }: { field: Field; value: string; onChange: (v: string) => void }) {
  const t = useTranslations("fields");
  const id = `f-${field.name}`;
  const hint = t.has(`${field.name}.hint`) ? t(`${field.name}.hint`) : null;
  const cls = "mt-1 w-full h-12 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 text-base dark:bg-night focus:border-heart outline-none";
  const required = "required" in field && field.required;
  return (
    <div className={field.name === "listOfText" ? "sm:col-span-2" : ""}>
      <label htmlFor={id} className="font-medium">{t(`${field.name}.label`)}{required && <span aria-hidden className="text-heart-deep dark:text-coral"> *</span>}</label>
      {field.kind === "select" ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>
          {field.choices.map((c) => <option key={c} value={c}>{t(`${field.name}.${choiceKey(c)}`)}</option>)}
        </select>
      ) : field.name === "listOfText" ? (
        <textarea id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={4} required={required}
          aria-describedby={hint ? `${id}-h` : undefined} className={cls.replace("h-12", "") + " py-2"} />
      ) : (
        <input id={id} type={field.kind === "number" ? "number" : field.kind} value={value} required={required}
          autoComplete={field.kind === "password" ? "off" : undefined}
          aria-describedby={hint ? `${id}-h` : undefined} onChange={(e) => onChange(e.target.value)} className={cls} />
      )}
      {hint && <p id={`${id}-h`} className="mt-1 text-sm text-ink/65 dark:text-white/60">{hint}</p>}
    </div>
  );
}

function BatchList({ files, states, maxMb }: { files: File[]; states: ItemState<Result>[]; maxMb: number }) {
  const t = useTranslations();
  return (
    <ol className="mt-5 flex flex-col gap-2" aria-label={t("batch.progress")} data-testid="batch-list">
      {files.map((f, i) => {
        const st = states[i] ?? { status: "queued" };
        return (
          <li key={`${f.name}-${i}`} className="rounded-2xl bg-blush/70 dark:bg-night-2 px-4 py-3">
            <div className="flex items-center gap-3">
              {st.status === "done" ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
                : st.status === "error" ? <AlertCircle className="size-5 shrink-0 text-heart-deep dark:text-coral" aria-hidden />
                : st.status === "running" ? <Loader2 className="size-5 shrink-0 animate-spin text-heart" aria-hidden />
                : <span className="size-5 shrink-0 rounded-full border-2 border-ink/25 dark:border-white/30" aria-hidden />}
              <span className="flex-1 min-w-0 truncate font-medium">{f.name}</span>
              <span className="text-sm tabular-nums text-ink/70 dark:text-white/65" data-status={st.status}>
                {st.status === "queued" ? t("batch.queued")
                  : st.status === "running" ? (st.pct >= 100 ? t("tool.processing") : t("tool.uploading", { pct: st.pct }))
                  : st.status === "done" ? <a href={st.result.url} download={st.result.name} className="font-semibold underline underline-offset-4">{t("batch.downloadOne")}</a>
                  : t(`errors.${t.has(`errors.${st.code}`) ? st.code : "upstream"}`, { mb: maxMb, name: f.name })}
              </span>
            </div>
            {st.status === "running" && (
              <div className="mt-2 h-1.5 rounded-full bg-white dark:bg-night overflow-hidden" role="progressbar" aria-label={f.name}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={st.pct}>
                <div className={`h-full hero-wash transition-[width] duration-300 ${st.pct >= 100 ? "w-1/3 animate-[slide_1.2s_ease-in-out_infinite]" : ""}`}
                  style={st.pct < 100 ? { width: `${st.pct}%` } : undefined} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
