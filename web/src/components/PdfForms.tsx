"use client";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { useTranslations } from "next-intl";
import {
  Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, CircleDot, ClipboardList, Download, FileUp, ListChecks, Loader2,
  MousePointer2, PenLine, PencilRuler, SquareCheck, TextCursorInput, Trash2,
} from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { viewSize, type PageGeom } from "@/lib/sign/geometry";
import { loadPdfjs, openPdf } from "@/lib/sign/browser";
import {
  DEFAULT_SIZE, NEW_KINDS, dateToIso, formsName, isoToDate, missingRequired, moveField, newField, resizeField,
  type FieldValue, type FormInfo, type FormKind, type NewField, type NewKind, type Widget,
} from "@/lib/forms/model";
import { takeHandoff } from "@/lib/handoff";

type Tab = "fill" | "create";
type T = ReturnType<typeof useTranslations<"forms">>;
const KIND_ICON: Record<FormKind, typeof TextCursorInput> = {
  text: TextCursorInput, checkbox: SquareCheck, radio: CircleDot, dropdown: ChevronDown, list: ListChecks, date: Calendar, signature: PenLine,
};
let seq = 0;
const input = "w-full rounded-xl border-2 border-ink/15 dark:border-white/20 bg-white dark:bg-night px-3 outline-none focus:border-heart disabled:opacity-60";

export default function PdfForms() {
  const t = useTranslations("forms");
  const [name, setName] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [geoms, setGeoms] = useState<PageGeom[]>([]);
  const [cur, setCur] = useState(0);
  const [tab, setTab] = useState<Tab>("fill");
  const [fields, setFields] = useState<FormInfo[]>([]);
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [flatten, setFlatten] = useState(false);
  const [drawn, setDrawn] = useState<NewField[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [kind, setKind] = useState<NewKind | null>("text");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; name: string; bytes: Uint8Array } | null>(null);
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = drawn.find((f) => f.id === sel) ?? null;

  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  // pdf.js and pdf-lib (via @/lib/forms/pdf) load at the first sign of intent, not with the page
  useEffect(() => {
    const evs = ["pointerdown", "pointermove", "keydown", "dragenter", "touchstart"] as const;
    const warm = () => { evs.forEach((e) => removeEventListener(e, warm)); loadPdfjs(); import("@/lib/forms/pdf"); };
    evs.forEach((e) => addEventListener(e, warm, { passive: true, once: true }));
    return () => evs.forEach((e) => removeEventListener(e, warm));
  }, []);

  const load = useCallback(async (data: Uint8Array, fileName: string, keepTab?: Tab) => {
    const [{ doc: d, geoms: g }, { readForm }] = await Promise.all([openPdf(data), import("@/lib/forms/pdf")]);
    const f = await readForm(data).catch(() => []);
    setBytes(data); setDoc(d); setGeoms(g); setName(fileName); setFields(f); setValues({}); setMissing([]);
    setDrawn([]); setSel(null); setCur(0); setResult(null);
    setTab(keepTab ?? "fill");
  }, []);

  const open = useCallback(async (file: File) => {
    setError(null); setLoading(true);
    try {
      if (!(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) throw new Error("type");
      await load(new Uint8Array(await file.arrayBuffer()), file.name);
    } catch {
      setError(t("badFile", { name: file.name }));
    } finally {
      setLoading(false);
    }
  }, [load, t]);

  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) void open(handed[0]);
  }, [open]);

  const setValue = (n: string, v: FieldValue) => {
    setValues((x) => ({ ...x, [n]: v })); setResult(null);
    setMissing((m) => m.filter((k) => k !== n));
  };
  const valueOf = (f: FormInfo) => values[f.name] ?? f.value;

  // ---- Create tab ----
  const taken = () => [...fields.map((f) => f.name), ...drawn.map((f) => f.name)];
  const addField = (k: NewKind, page: number, box: { x: number; y: number; w: number; h: number }) => {
    const f = newField(k, page, box, ++seq, taken());
    // a radio placed right after another radio joins its group as the next option
    const prev = selected?.kind === "radio" && k === "radio" ? selected : null;
    const nf = prev ? { ...f, name: prev.name, option: String(drawn.filter((d) => d.kind === "radio" && d.name === prev.name).length + 1) } : f;
    setDrawn((d) => [...d, nf]); setSel(nf.id); setResult(null);
    setNotice(t("added", { kind: t(`kinds.${k}`), n: page + 1 }));
  };
  const patch = (id: number, p: Partial<NewField> | ((f: NewField) => NewField)) => {
    setDrawn((d) => d.map((f) => (f.id === id ? (typeof p === "function" ? p(f) : { ...f, ...p }) : f))); setResult(null);
  };
  const remove = (id: number) => { setDrawn((d) => d.filter((f) => f.id !== id)); setSel(null); setResult(null); setNotice(t("removed")); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      if (tab !== "create" || !selected) return;
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); remove(selected.id); }
      if (e.key === "Escape") setSel(null);
      const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (d[e.key]) { e.preventDefault(); const k = e.shiftKey ? 0.02 : 0.004; patch(selected.id, (f) => moveField(f, d[e.key][0] * k, d[e.key][1] * k)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const download = (out: Uint8Array, mode: Tab) =>
    setResult({ url: URL.createObjectURL(new Blob([out as Uint8Array<ArrayBuffer>], { type: "application/pdf" })), name: formsName(name, mode), bytes: out });

  const generate = async () => {
    if (!bytes) return;
    setError(null);
    if (tab === "fill") {
      const miss = missingRequired(fields, values);
      setMissing(miss);
      if (miss.length) {
        const first = fields.find((f) => f.name === miss[0])?.widgets[0];
        if (first) setCur(first.page);
        return setError(t("missing", { count: miss.length, names: miss.join(", ") }));
      }
    } else if (!drawn.length) return setError(t("nothing"));
    setBusy(true);
    const m = await import("@/lib/forms/pdf");
    try {
      const out = tab === "fill" ? await m.fillForm(bytes, values, { flatten }) : await m.createFields(bytes, drawn);
      download(out, tab);
    } catch (e) {
      setError(e instanceof m.UnsupportedText ? t("unsupported") : t("failed"));
    } finally {
      setBusy(false);
    }
  };

  /** After creating a form, test it right away in the Fill tab. */
  const fillCreated = async () => {
    if (!result) return;
    const r = result;
    setBusy(true);
    try { await load(r.bytes, formsName(name, "create"), "fill"); } finally { setBusy(false); }
  };

  const reset = () => { setDoc(null); setBytes(null); setGeoms([]); setFields([]); setDrawn([]); setResult(null); setError(null); };

  if (!doc) {
    return (
      <div className="mt-10">
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void open(f); }}
          className="fold rounded-[24px] border-2 border-dashed border-ink/25 dark:border-white/25 px-6 py-12 text-center">
          {loading ? <Loader2 className="mx-auto size-10 animate-spin text-heart" aria-hidden /> : <FileUp className="mx-auto size-10 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />}
          <p className="mt-3 font-display text-2xl font-semibold">{t("drop")}</p>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={loading}
            className="mt-5 rounded-full hero-wash text-white px-6 py-3 font-semibold shadow-lg shadow-heart/25">{t("choose")}</button>
          <input ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ""; }} />
        </div>
        {error && <Alert>{error}</Alert>}
        <p className="mt-4 text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
      </div>
    );
  }

  const geom = geoms[cur];
  const fillable = fields.filter((f) => f.type !== "signature");
  const pageWidgets = fields.flatMap((f) => f.widgets.filter((w) => w.page === cur).map((w, i) => ({ f, w, key: `${f.name}#${i}` })));
  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <p className="sr-only" aria-live="polite">{notice}</p>
      <section aria-label={t("document")} className="min-w-0 flex flex-col gap-3">
        <div role="tablist" aria-label={t("mode")} className="inline-flex self-start rounded-full bg-blush/70 dark:bg-night-2 p-1">
          {(["fill", "create"] as Tab[]).map((id) => (
            <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="forms-panel" data-tab={id}
              onClick={() => { setTab(id); setError(null); setResult(null); setSel(null); }}
              className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold transition-colors ${tab === id ? "bg-white dark:bg-night text-heart-deep dark:text-coral shadow" : "text-ink/75 dark:text-white/70 hover:text-ink dark:hover:text-white"}`}>
              {id === "fill" ? <ClipboardList className="size-4" aria-hidden /> : <PencilRuler className="size-4" aria-hidden />}{t(id)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-sm text-ink/70 dark:text-white/65">
          <span className="min-w-0 flex-1 truncate font-medium text-ink dark:text-white" title={name}>{name}</span>
          <button type="button" aria-label={t("prev")} disabled={cur === 0} onClick={() => setCur((c) => c - 1)} className="size-8 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night-2 disabled:opacity-30"><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden /></button>
          <span className="tabular-nums">{t("pageOf", { n: cur + 1, total: geoms.length })}</span>
          <button type="button" aria-label={t("next")} disabled={cur >= geoms.length - 1} onClick={() => setCur((c) => c + 1)} className="size-8 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night-2 disabled:opacity-30"><ChevronRight className="size-4 rtl:rotate-180" aria-hidden /></button>
          <button type="button" onClick={reset} className="rounded-full px-3 py-1 font-semibold hover:bg-blush dark:hover:bg-night-2">{t("other")}</button>
        </div>
        {tab === "create" && (
          <div role="toolbar" aria-label={t("kindsLabel")} className="flex flex-wrap items-center gap-1 rounded-2xl bg-blush/70 dark:bg-night-2 p-1.5">
            <ToolBtn label={t("select")} active={kind === null} onClick={() => setKind(null)} icon={MousePointer2} id="select" />
            <span className="mx-1 h-6 w-px bg-ink/15 dark:bg-white/20" aria-hidden />
            {NEW_KINDS.map((k) => <ToolBtn key={k} id={k} label={t(`kinds.${k}`)} active={kind === k} onClick={() => { setKind(k); }} icon={KIND_ICON[k]} withText />)}
          </div>
        )}
        <p className="text-sm text-ink/70 dark:text-white/65">{tab === "fill" ? (fields.length ? t("fillHint") : "") : kind ? t("createHint") : t("selectHint")}</p>
        <div id="forms-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          <Sheet doc={doc} geom={geom} index={cur} drawKind={tab === "create" ? kind : null}
            onDraw={(box) => { if (kind) addField(kind, cur, box); }} onBlank={() => setSel(null)}>
            {tab === "fill"
              ? pageWidgets.map(({ f, w, key }) => (
                <FillWidget key={key} f={f} w={w} value={valueOf(f)} invalid={missing.includes(f.name)} t={t} onChange={(v) => setValue(f.name, v)} />
              ))
              : <>
                {pageWidgets.map(({ f, w, key }) => (
                  <div key={key} className="absolute border border-dashed border-ink/40 bg-ink/5 pointer-events-none" style={pos(w)} title={f.name} aria-hidden />
                ))}
                {drawn.filter((f) => f.page === cur).map((f) => (
                  <DrawnBox key={f.id} f={f} active={f.id === sel} interactive={kind === null || f.id === sel} t={t}
                    onSelect={() => setSel(f.id)} onChange={(fn) => patch(f.id, fn)} />
                ))}
              </>}
          </Sheet>
        </div>
      </section>

      <aside className="flex flex-col gap-5">
        {tab === "fill" ? (
          fields.length === 0 ? (
            <section className="rounded-[20px] border-2 border-dashed border-heart/50 p-5 flex flex-col gap-3" data-testid="no-fields">
              <h2 className="font-display text-lg font-semibold">{t("noFields")}</h2>
              <p className="text-sm text-ink/75 dark:text-white/70">{t("noFieldsHint")}</p>
              <button type="button" onClick={() => setTab("create")} className="self-start inline-flex items-center gap-2 rounded-full hero-wash text-white px-5 py-2.5 font-semibold">
                <PencilRuler className="size-4" aria-hidden />{t("goCreate")}
              </button>
            </section>
          ) : (
            <section aria-labelledby="fill-h" className="rounded-[20px] bg-blush/70 dark:bg-night-2 p-4 flex flex-col gap-3">
              <h2 id="fill-h" className="font-display text-lg font-semibold">{t("fieldsTitle", { count: fields.length })}</h2>
              <div className="flex flex-col gap-3 max-h-[55vh] overflow-y-auto pe-1">
                {fields.map((f) => (
                  <FieldRow key={f.name} f={f} value={valueOf(f)} invalid={missing.includes(f.name)} t={t}
                    onChange={(v) => setValue(f.name, v)} onFocus={() => { const w = f.widgets[0]; if (w) setCur(w.page); }} />
                ))}
              </div>
              {fillable.length > 0 && (
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={flatten} onChange={(e) => { setFlatten(e.target.checked); setResult(null); }} className="mt-0.5 size-4 accent-heart" data-testid="flatten" />
                  <span><span className="font-semibold">{t("flatten")}</span><br /><span className="text-ink/70 dark:text-white/65">{t("flattenHint")}</span></span>
                </label>
              )}
            </section>
          )
        ) : (
          <section aria-labelledby="create-h" className="rounded-[20px] border-2 border-ink/10 dark:border-white/15 p-4 flex flex-col gap-3">
            <h2 id="create-h" className="font-display text-lg font-semibold">{selected ? t("editing", { kind: t(`kinds.${selected.kind}`) }) : t("newFields", { count: drawn.length })}</h2>
            {selected ? <FieldProps f={selected} t={t} onChange={(p) => patch(selected.id, p)} onDelete={() => remove(selected.id)} />
              : <p className="text-sm text-ink/70 dark:text-white/65">{t("noneSelected")}</p>}
            {drawn.length > 0 && (
              <ol className="flex flex-col gap-1 text-sm border-t border-ink/10 dark:border-white/15 pt-3">
                {drawn.map((f) => {
                  const I = KIND_ICON[f.kind];
                  return (
                    <li key={f.id}>
                      <button type="button" onClick={() => { setSel(f.id); setCur(f.page); setKind(null); }} aria-current={f.id === sel ? "true" : undefined}
                        className={`w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-start ${f.id === sel ? "bg-blush dark:bg-night-2 font-semibold" : "hover:bg-blush/60 dark:hover:bg-night-2/60"}`}>
                        <I className="size-4 shrink-0 text-heart" aria-hidden /><span className="truncate flex-1">{f.name}{f.kind === "radio" ? ` · ${f.option}` : ""}</span>
                        {f.required && <span className="text-heart-deep dark:text-coral" aria-label={t("required")}>*</span>}
                        <span className="text-xs tabular-nums text-ink/60 dark:text-white/55">p.{f.page + 1}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        )}
        <div className="flex flex-col gap-3">
          <button type="button" onClick={generate} disabled={busy || (tab === "fill" && fields.length === 0)} data-testid="generate"
            className="inline-flex items-center justify-center gap-3 rounded-full hero-wash text-white px-8 py-4 text-lg font-bold shadow-[0_8px_24px_-8px_rgba(255,45,70,0.6)] disabled:opacity-50">
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />} {t(tab === "fill" ? "saveFill" : "saveCreate")}
          </button>
          {error && <Alert>{error}</Alert>}
          <div aria-live="polite" className="flex flex-col gap-2">
            {result && (
              <>
                <a href={result.url} download={result.name} data-testid="download" className="inline-flex w-full items-center gap-3 rounded-full bg-heart-deep text-white px-6 py-4 font-semibold hover:bg-ink dark:hover:bg-coral dark:hover:text-ink break-all">
                  <Download className="size-5 shrink-0" aria-hidden /> {t("download", { file: result.name })}
                </a>
                {tab === "create" && (
                  <button type="button" onClick={fillCreated} className="self-start rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 text-sm font-semibold hover:border-heart">{t("tryFill")}</button>
                )}
              </>
            )}
          </div>
          <p className="text-sm text-ink/70 dark:text-white/65">{t("local")}</p>
        </div>
      </aside>
    </div>
  );
}

const pos = (b: { x: number; y: number; w: number; h: number }) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });

function Alert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="mt-1 rounded-2xl border-2 border-heart-deep px-4 py-3 font-medium text-heart-deep dark:text-coral dark:border-coral">{children}</p>;
}

function ToolBtn({ id, label, active, onClick, icon: I, withText }: { id: string; label: string; active: boolean; onClick: () => void; icon: typeof Check; withText?: boolean }) {
  return (
    <button type="button" aria-pressed={active} title={label} aria-label={withText ? undefined : label} data-kind={id} onClick={onClick}
      className={`h-10 inline-flex items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium transition-colors ${active ? "bg-heart text-white shadow" : "hover:bg-white dark:hover:bg-night"}`}>
      <I className="size-[18px]" aria-hidden />{withText && <span className="hidden sm:inline">{label}</span>}{withText && <span className="sr-only sm:hidden">{label}</span>}
    </button>
  );
}

/** A field control laid over its widget on the page. */
function FillWidget({ f, w, value, invalid, t, onChange }: { f: FormInfo; w: Widget; value: FieldValue; invalid: boolean; t: T; onChange: (v: FieldValue) => void }) {
  const ring = invalid ? "ring-2 ring-heart" : "";
  const box = `absolute ${ring}`;
  const label = `${f.name}${f.required ? ` (${t("required")})` : ""}`;
  const base = "size-full bg-[#e8eefc]/80 hover:bg-[#dbe4fb] focus:bg-white text-[#1b2539] outline-none focus:ring-2 focus:ring-heart disabled:opacity-60";
  if (f.type === "signature")
    return <div className={`${box} grid place-items-center border border-dashed border-heart/70 bg-blush/50 text-heart-deep`} style={pos(w)} title={t("signatureNote")} data-field={f.name}><PenLine className="size-4" aria-label={t("kinds.signature")} /></div>;
  if (f.type === "checkbox")
    return (
      <button type="button" role="checkbox" aria-checked={value === true} aria-label={label} disabled={f.readOnly} data-field={f.name}
        onClick={() => onChange(value !== true)} className={`${box} ${base} grid place-items-center`} style={pos(w)}>
        {value === true && <Check className="size-[80%]" strokeWidth={3} aria-hidden />}
      </button>
    );
  if (f.type === "radio")
    return (
      <button type="button" role="radio" aria-checked={value === w.option} aria-label={`${label}: ${w.option}`} disabled={f.readOnly} data-field={f.name} data-option={w.option}
        onClick={() => onChange(w.option ?? "")} className={`${box} ${base} rounded-full grid place-items-center`} style={pos(w)}>
        {value === w.option && <span className="size-[55%] rounded-full bg-[#1b2539]" aria-hidden />}
      </button>
    );
  if (f.type === "dropdown" || f.type === "list")
    return (
      <div className={box} style={{ ...pos(w), containerType: "size" }}>
        <select aria-label={label} disabled={f.readOnly} data-field={f.name} multiple={f.type === "list"} style={{ fontSize: f.type === "list" ? "clamp(8px, 18cqh, 14px)" : "clamp(8px, 62cqh, 16px)" }}
          value={f.type === "list" ? (value as string[]) : String(value)}
          onChange={(e) => onChange(f.type === "list" ? [...e.target.selectedOptions].map((o) => o.value) : e.target.value)} className={`${base} px-1`}>
          {f.type === "dropdown" && <option value="">—</option>}
          {f.options!.map((o) => <option key={o}>{o}</option>)}
        </select>
      </div>
    );
  return (
    <div className={box} style={{ ...pos(w), containerType: "size" }}>
      {f.multiline
        ? <textarea aria-label={label} disabled={f.readOnly} data-field={f.name} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${base} px-1 resize-none`} style={{ fontSize: "clamp(8px, 14cqh, 14px)" }} />
        : <input aria-label={label} disabled={f.readOnly} data-field={f.name} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${base} px-1`}
          placeholder={f.type === "date" ? t("datePlaceholder") : undefined} inputMode={f.type === "date" ? "numeric" : undefined} style={{ fontSize: "clamp(8px, 62cqh, 16px)" }} />}
    </div>
  );
}

/** The same field in the side list (full size, keyboard/screen-reader friendly). */
function FieldRow({ f, value, invalid, t, onChange, onFocus }: { f: FormInfo; value: FieldValue; invalid: boolean; t: T; onChange: (v: FieldValue) => void; onFocus: () => void }) {
  const id = `ff-${f.name}`;
  const err = invalid ? "border-heart" : "";
  const I = KIND_ICON[f.type];
  const title = (
    <span className="flex items-center gap-1.5 font-medium">
      <I className="size-4 text-heart shrink-0" aria-hidden /><span className="truncate">{f.name}</span>
      {f.required && <span className="text-heart-deep dark:text-coral" title={t("required")}>*<span className="sr-only"> ({t("required")})</span></span>}
    </span>
  );
  if (f.type === "signature")
    return <div className="text-sm flex flex-col gap-1" onFocus={onFocus}>{title}<span className="text-ink/70 dark:text-white/65">{t("signatureNote")}</span></div>;
  if (f.type === "checkbox")
    return <label className="flex items-center gap-2 text-sm" onFocus={onFocus}><input id={id} type="checkbox" disabled={f.readOnly} checked={value === true} onChange={(e) => onChange(e.target.checked)} className={`size-4 accent-heart ${invalid ? "outline outline-2 outline-heart" : ""}`} />{title}</label>;
  if (f.type === "radio")
    return (
      <fieldset className="text-sm" onFocus={onFocus}><legend>{title}</legend>
        <div className={`mt-1 flex flex-wrap gap-3 rounded-lg ${invalid ? "outline outline-2 outline-heart p-1" : ""}`}>{f.options!.map((o) => (
          <label key={o} className="flex items-center gap-1.5"><input type="radio" name={id} disabled={f.readOnly} checked={value === o} onChange={() => onChange(o)} className="size-4 accent-heart" />{o}</label>
        ))}</div>
      </fieldset>
    );
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm" onFocus={onFocus}>{title}
      {f.type === "date" ? (
        <input id={id} type="date" disabled={f.readOnly} value={dateToIso(String(value))} onChange={(e) => onChange(isoToDate(e.target.value))} className={`${input} h-10 ${err}`} />
      ) : f.type === "text" ? (f.multiline
        ? <textarea id={id} rows={3} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${input} py-2 ${err}`} />
        : <input id={id} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${input} h-10 ${err}`} />)
        : f.type === "dropdown"
          ? <select id={id} disabled={f.readOnly} value={String(value)} onChange={(e) => onChange(e.target.value)} className={`${input} h-10 ${err} dark:[&>option]:bg-night`}><option value="">—</option>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
          : <select id={id} multiple disabled={f.readOnly} value={value as string[]} onChange={(e) => onChange([...e.target.selectedOptions].map((o) => o.value))} className={`${input} py-1 ${err}`}>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>}
    </label>
  );
}

/** Properties of the field selected in the Create tab. */
function FieldProps({ f, t, onChange, onDelete }: { f: NewField; t: T; onChange: (p: Partial<NewField>) => void; onDelete: () => void }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <label className="flex flex-col gap-1 font-medium">{f.kind === "radio" ? t("groupName") : t("fieldName")}
        <input value={f.name} onChange={(e) => onChange({ name: e.target.value.replace(/[.\s]+/g, "_") })} className={`${input} h-10`} data-testid="field-name" />
      </label>
      {f.kind === "radio" && (
        <label className="flex flex-col gap-1 font-medium">{t("optionValue")}
          <input value={f.option} onChange={(e) => onChange({ option: e.target.value })} className={`${input} h-10`} />
        </label>
      )}
      {f.kind === "dropdown" && (
        <label className="flex flex-col gap-1 font-medium">{t("options")}
          <textarea rows={4} value={f.options.join("\n")} onChange={(e) => onChange({ options: e.target.value.split("\n") })} className={`${input} py-2`} />
        </label>
      )}
      {(f.kind === "text" || f.kind === "date") && (
        <label className="flex flex-col gap-1 font-medium">{t("defaultValue")}
          <input value={f.value} placeholder={f.kind === "date" ? t("datePlaceholder") : undefined} onChange={(e) => onChange({ value: e.target.value })} className={`${input} h-10`} />
        </label>
      )}
      {f.kind === "dropdown" && (
        <label className="flex flex-col gap-1 font-medium">{t("defaultValue")}
          <select value={f.value} onChange={(e) => onChange({ value: e.target.value })} className={`${input} h-10 dark:[&>option]:bg-night`}>
            <option value="">—</option>{f.options.filter((o) => o.trim()).map((o) => <option key={o}>{o.trim()}</option>)}
          </select>
        </label>
      )}
      {(f.kind === "checkbox" || f.kind === "radio") && (
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.kind === "checkbox" ? f.value === "true" : f.value === f.option && !!f.option}
          onChange={(e) => onChange({ value: e.target.checked ? (f.kind === "checkbox" ? "true" : f.option) : "" })} className="size-4 accent-heart" />{t("checkedDefault")}</label>
      )}
      <label className="flex items-center gap-2"><input type="checkbox" checked={f.required} onChange={(e) => onChange({ required: e.target.checked })} className="size-4 accent-heart" data-testid="field-required" />{t("required")}</label>
      <button type="button" onClick={onDelete} className="self-start inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-4 py-2 font-semibold hover:border-heart hover:text-heart-deep dark:hover:text-coral">
        <Trash2 className="size-4" aria-hidden />{t("delete")}
      </button>
    </div>
  );
}

/** A field drawn in the Create tab: drag to move, bottom-right handle to resize. */
function DrawnBox({ f, active, interactive, t, onSelect, onChange }: {
  f: NewField; active: boolean; interactive: boolean; t: T; onSelect: () => void; onChange: (fn: (f: NewField) => NewField) => void;
}) {
  const drag = useRef<{ x: number; y: number; start: NewField; resize: boolean; rect: DOMRect } | null>(null);
  const start = (resize: boolean) => (e: RPointerEvent<HTMLElement>) => {
    if (!interactive) return;
    e.stopPropagation(); e.preventDefault();
    onSelect();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = (e.currentTarget.closest("[data-testid=page]") as HTMLElement).getBoundingClientRect();
    drag.current = { x: e.clientX, y: e.clientY, start: f, resize, rect };
  };
  const move = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.rect.width, dy = (e.clientY - d.y) / d.rect.height;
    onChange(() => (d.resize ? resizeField(d.start, dx, dy) : moveField(d.start, dx, dy)));
  };
  const up = () => { drag.current = null; };
  const I = KIND_ICON[f.kind];
  return (
    <div data-testid="new-field" data-kind={f.kind} role="button" tabIndex={0} aria-pressed={active} aria-label={`${t(`kinds.${f.kind}`)}: ${f.name}`}
      onFocus={onSelect} onPointerDown={start(false)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      className={`absolute touch-none outline-none flex items-center gap-1 overflow-hidden px-1 text-[11px] font-semibold text-[#1b2539]
        ${f.kind === "radio" ? "rounded-full justify-center" : "rounded-[3px]"}
        ${active ? "bg-[#ffe3e7]/90 ring-2 ring-heart" : "bg-[#ffe3e7]/70 ring-1 ring-heart/70 hover:ring-2"} ${interactive ? "cursor-move" : "pointer-events-none"}`}
      style={pos(f)}>
      <I className="size-3 shrink-0 text-heart-deep" aria-hidden />
      {f.kind !== "checkbox" && f.kind !== "radio" && <span className="truncate">{f.name}{f.required ? " *" : ""}</span>}
      {active && (
        <span aria-hidden data-testid="resize" onPointerDown={start(true)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          className="absolute -end-1.5 -bottom-1.5 size-3.5 rounded-full border-2 border-white bg-heart shadow cursor-nwse-resize touch-none rtl:cursor-nesw-resize" />
      )}
    </div>
  );
}

/** One page rendered by pdf.js; children are positioned over it in page fractions. */
function Sheet({ doc, geom, index, drawKind, onDraw, onBlank, children }: {
  doc: PDFDocumentProxy; geom: PageGeom; index: number; drawKind: NewKind | null;
  onDraw: (box: { x: number; y: number; w: number; h: number }) => void; onBlank: () => void; children: React.ReactNode;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fit, setFit] = useState(0);
  const [rendering, setRendering] = useState(true);
  const [draft, setDraft] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const s = viewSize(geom);
  useEffect(() => {
    const el = outer.current!;
    const ro = new ResizeObserver(() => setFit(el.clientWidth - 24));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cssW = fit ? Math.round(Math.min(fit, 900)) : 0;
  const cssH = Math.round((cssW * s.height) / s.width);
  useEffect(() => {
    if (!cssW || !canvas.current) return;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let dead = false;
    setRendering(true);
    (async () => {
      const p = await doc.getPage(index + 1);
      if (dead) return;
      const vp = p.getViewport({ scale: (cssW / s.width) * Math.min(window.devicePixelRatio || 1, 2) });
      const c = canvas.current!;
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      task = p.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp, annotationMode: 0 } as Parameters<typeof p.render>[0]);
      try { await task.promise; if (!dead) setRendering(false); } catch { /* cancelled */ }
    })();
    return () => { dead = true; task?.cancel(); };
  }, [doc, index, cssW, s.width]);
  const frac = (e: { clientX: number; clientY: number }) => {
    const r = sheet.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const down = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget && e.target !== canvas.current) return;
    if (!drawKind) return onBlank();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = frac(e);
    setDraft({ a: p, b: p });
  };
  const move = (e: RPointerEvent<HTMLDivElement>) => { if (draft) setDraft({ ...draft, b: frac(e) }); };
  const up = () => {
    if (!draft || !drawKind) return;
    const x = Math.min(draft.a.x, draft.b.x), y = Math.min(draft.a.y, draft.b.y);
    let w = Math.abs(draft.b.x - draft.a.x), h = Math.abs(draft.b.y - draft.a.y);
    setDraft(null);
    // a click (or a tiny drag) drops a field of the default size
    if (w * s.width < 6 || h * s.height < 6) {
      const [dw, dh] = DEFAULT_SIZE[drawKind];
      w = dw / s.width; h = dh / s.height;
    }
    onDraw({ x: Math.min(x, 1 - w), y: Math.min(y, 1 - h), w, h });
  };
  const db = draft && { x: Math.min(draft.a.x, draft.b.x), y: Math.min(draft.a.y, draft.b.y), w: Math.abs(draft.b.x - draft.a.x), h: Math.abs(draft.b.y - draft.a.y) };
  return (
    <div ref={outer} className="min-w-0 overflow-auto rounded-2xl bg-ink/5 dark:bg-white/5 p-3 max-h-[85vh]">
      <div ref={sheet} data-testid="page" className={`relative mx-auto bg-white shadow-[0_6px_24px_-10px_rgba(27,37,57,0.45)] select-none ${drawKind ? "cursor-crosshair touch-none" : ""}`}
        style={{ width: cssW, height: cssH }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDraft(null)}>
        <canvas ref={canvas} className="absolute inset-0 size-full pointer-events-none" aria-hidden />
        {rendering && <Loader2 className="absolute inset-0 m-auto size-8 animate-spin text-heart" aria-hidden />}
        {children}
        {db && <div className="absolute border-2 border-dashed border-heart bg-heart/10 pointer-events-none" style={pos(db)} />}
      </div>
    </div>
  );
}
