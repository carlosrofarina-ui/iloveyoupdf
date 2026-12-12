"use client";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Download, FileUp, Loader2, RotateCcw, X } from "lucide-react";
import { getTool, accepts, choiceKey, type Field } from "@/lib/tools";
import { diffLines, moveItem, type DiffLine } from "@/lib/diff";
import { imageToJpeg, postTool } from "@/lib/upload";
import { takeHandoff } from "@/lib/handoff";
import { SignaturePad } from "./SignaturePad";
import { PhoneRelay } from "./PhoneRelay";
import { SaveToHistory } from "./account/SaveToHistory";
import { CloudImport, CloudSave } from "./account/Cloud";

type Result = { url: string; name: string };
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
  const [diff, setDiff] = useState<DiffLine[] | null>(null);
  const [over, setOver] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const signature = useRef<(() => Promise<Blob | null>) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const multi = tool.max > 1;
  const local = tool.runner === "browser";

  const add = (list: FileList | File[]) => {
    setError(null);
    const incoming = Array.from(list);
    const bad = incoming.find((f) => !accepts(tool, f.name, f.type));
    if (bad) setError(t("errors.wrong_type", { name: bad.name }));
    const ok = incoming.filter((f) => accepts(tool, f.name, f.type));
    setFiles((cur) => (multi ? [...cur, ...ok] : ok.slice(0, 1)).slice(0, tool.max));
  };

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) add(handed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => results.forEach((r) => URL.revokeObjectURL(r.url)), [results]);

  const reset = () => { setFiles([]); setResults([]); setDiff(null); setPhase("idle"); setPct(0); setError(null); };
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
          out.push({ url: URL.createObjectURL(blob), name: `${baseName(f.name)}-${tool.id}.jpg` });
        }
        setResults(out);
        setPhase("done");
      } catch {
        fail("bad_type");
      }
      return;
    }

    if (tool.runner === "compare") {
      const texts: string[] = [];
      for (const f of files) {
        const form = new FormData();
        form.append("fileInput", f, f.name);
        const res = await send("extract-text", form, "a.txt");
        if (!res.ok) return fail(res.code);
        texts.push(await res.blob.text());
      }
      setDiff(diffLines(texts[0], texts[1]));
      setPhase("done");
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
    setResults([{ url: URL.createObjectURL(res.blob), name: res.name }]);
    setPhase("done");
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
          <p className="font-display text-3xl font-extrabold">{t("tool.done")}</p>
        </div>
        {diff && <CompareView diff={diff} />}
        <ul className="mt-6 flex flex-col gap-3">
          {results.map((r) => (
            <li key={r.url}>
              <a href={r.url} download={r.name}
                className="inline-flex items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 text-lg font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                <Download className="size-5 shrink-0" aria-hidden /> {t("tool.download", { file: r.name })}
              </a>
              <div className="mt-2 flex flex-wrap items-start gap-2"><SaveToHistory url={r.url} name={r.name} tool={tool.id} /><CloudSave url={r.url} name={r.name} /></div>
            </li>
          ))}
        </ul>
        <button type="button" onClick={reset} className="mt-6 inline-flex items-center gap-2 font-semibold underline underline-offset-4">
          <RotateCcw className="size-4" aria-hidden /> {t("tool.again")}
        </button>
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
          {multi && tool.id === "merge-pdf" && <p className="text-sm text-ink/70 dark:text-white/65">{t("tool.orderHint")}</p>}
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

      {tool.fields.length > 0 && (
        <fieldset className="grid gap-5 sm:grid-cols-2">
          <legend className="font-display text-xl font-semibold mb-3">{t("tool.options")}</legend>
          {tool.fields.map((f) => (
            <FieldInput key={f.name} field={f} value={values[f.name] ?? ""} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} />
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
        {busy && (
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

function FieldInput({ field, value, onChange }: { field: Field; value: string; onChange: (v: string) => void }) {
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

function CompareView({ diff }: { diff: DiffLine[] }) {
  const t = useTranslations("tool");
  const changed = diff.some((d) => d.op !== "same");
  if (!changed) return <p className="mt-4 text-lg">{t("compareSame")}</p>;
  return (
    <div className="mt-4">
      <p className="text-sm">{t("compareLegend")}</p>
      <pre className="mt-3 max-h-[60vh] overflow-auto rounded-2xl border-2 border-ink/10 dark:border-white/15 p-4 text-sm whitespace-pre-wrap">
        {diff.map((d, i) => (
          <div key={i} className={d.op === "add" ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100" : d.op === "del" ? "bg-rose-100 text-rose-950 line-through dark:bg-rose-950 dark:text-rose-100" : ""}>
            <span className="sr-only">{d.op === "add" ? t("added") : d.op === "del" ? t("removed") : ""} </span>
            {d.text || " "}
          </div>
        ))}
      </pre>
    </div>
  );
}
