"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowDown, ArrowUp, Check, CircleAlert, Download, FileUp, Layers, Loader2, Play, Plus, Save, Sparkles, Trash2, X,
} from "lucide-react";
import { choiceKey, getTool, type Field } from "@/lib/tools";
import { postTool } from "@/lib/upload";
import {
  PRESETS, SCAN, STEP_TOOLS, flowAccept, flowName, loadFlows, runBatch, runFlow, saveFlows, step, stepIO, upsertFlow, validate,
  type BatchResult, type Exec, type Flow, type Item, type Step, type StepState,
} from "@/lib/flows/model";
import { zip } from "@/lib/scan/zip";
import { stamp } from "@/lib/scan/names";
import { TOOL_ICONS } from "./icons";

type Result = { url: string; name: string };
const uid = () => Math.random().toString(36).slice(2, 10);

/** Runs one step in the browser: the scanner locally, everything else through /api/tools. */
const exec: Exec = async (st, input) => {
  if (st.tool === SCAN) {
    const [{ autoQuad, loadImage, render, toJpeg, MAX_SIDE }, { buildPdf }] = await Promise.all([import("@/lib/scan/browser"), import("@/lib/scan/pdf")]);
    const symbol = new Uint8Array(await (await fetch("/brand-symbol.png")).arrayBuffer());
    const pages = [];
    for (const f of input) {
      const src = await loadImage(f.blob);
      const c = render(src, autoQuad(src), "enhanced", MAX_SIDE * 0.75);
      pages.push({ jpeg: await toJpeg(c, 0.8), width: c.width, height: c.height });
    }
    const pdf = await buildPdf(pages, "a4", symbol);
    return { blob: new Blob([pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), name: "scan.pdf" };
  }
  const tool = getTool(st.tool)!;
  const form = new FormData();
  for (const f of input) form.append("fileInput", f.blob, f.name);
  for (const f of tool.fields) form.append(f.name, st.values[f.name] ?? f.default ?? "");
  const res = await postTool(st.tool, form, () => {}, `${input[0].name.replace(/\.[^.]+$/, "")}.${tool.out}`);
  if (!res.ok) throw new Error(res.code);
  return { blob: res.blob, name: res.name };
};

export default function FlowRunner() {
  const t = useTranslations("flows");
  const tt = useTranslations();
  const [saved, setSaved] = useState<Flow[]>([]);
  const [flow, setFlow] = useState<Flow>(() => ({ ...PRESETS[0], id: uid(), preset: false, steps: PRESETS[0].steps.map((s) => ({ ...s, values: { ...s.values } })) }));
  const [files, setFiles] = useState<File[]>([]);
  const [together, setTogether] = useState(true);
  const [states, setStates] = useState<StepState[][]>([]);
  const [errors, setErrors] = useState<(string | null)[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [zipped, setZipped] = useState<Result | null>(null);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { setSaved(loadFlows()); }, []);
  useEffect(() => () => { results.forEach((r) => URL.revokeObjectURL(r.url)); if (zipped) URL.revokeObjectURL(zipped.url); }, [results, zipped]);

  const name = (id: string) => (id === SCAN ? t("scanStep") : tt(`tools.${id}.name`));
  const flowTitle = (f: Flow) => (f.preset ? t(`presets.${f.id}`) : f.name);
  const invalid = validate(flow.steps);
  const firstMulti = flow.steps.length > 0 && stepIO(flow.steps[0].tool).multi;
  const batch = files.length > 1 && !(firstMulti && together);
  const runs = batch ? files.length : files.length ? 1 : 0;

  const setSteps = (fn: (s: Step[]) => Step[]) => { setFlow((f) => ({ ...f, steps: fn(f.steps) })); clearRun(); };
  const clearRun = () => { setStates([]); setErrors([]); setResults([]); setZipped(null); };
  const load = (f: Flow) => {
    setFlow({ id: f.preset ? uid() : f.id, name: f.preset ? t(`presets.${f.id}`) : f.name, steps: f.steps.map((s) => step(s.tool, s.values)) });
    clearRun();
    setNotice(t("loaded", { name: flowTitle(f) }));
  };
  const save = () => {
    const n = flow.name.trim();
    if (!n) return setNotice(t("needName"));
    const next = upsertFlow(saved, { ...flow, name: n });
    setSaved(next); saveFlows(next); setNotice(t("savedOk", { name: n }));
  };
  const forget = (id: string) => { const next = saved.filter((f) => f.id !== id); setSaved(next); saveFlows(next); };

  const run = async () => {
    if (invalid || !files.length) return;
    clearRun(); setRunning(true);
    const items: Item[] = files.map((f) => ({ blob: f, name: f.name }));
    const grid = Array.from({ length: runs }, () => flow.steps.map((): StepState => "waiting"));
    setStates(grid.map((r) => [...r])); setErrors(Array(runs).fill(null));
    const mark = (file: number, s: number, state: StepState, code?: string) => {
      setStates((g) => g.map((row, i) => (i === file ? row.map((x, j) => (j === s ? state : x)) : row)));
      if (code) setErrors((e) => e.map((x, i) => (i === file ? tt(`errors.${code}`, { mb: 100, name: "" }) : x)));
    };
    let out: BatchResult[];
    if (batch) out = await runBatch(items, flow.steps, exec, (p) => mark(p.file, p.step, p.state, p.code));
    else {
      try { out = [{ ok: true, item: await runFlow(items, flow.steps, exec, (p) => mark(0, p.step, p.state, p.code)) }]; }
      catch (e) { const err = e as { step: number; code: string }; out = [{ ok: false, step: err.step, code: err.code }]; }
    }
    const res: Result[] = [];
    out.forEach((r, i) => { if (r.ok) res.push({ url: URL.createObjectURL(r.item.blob), name: flowName(files[batch ? i : 0].name, r.item.name) }); });
    setResults(res);
    if (res.length > 1) {
      const entries = await Promise.all(res.map(async (r, i) => ({ name: `${String(i + 1).padStart(2, "0")}-${r.name}`, data: new Uint8Array(await (await fetch(r.url)).arrayBuffer()) })));
      setZipped({ url: URL.createObjectURL(new Blob([zip(entries) as Uint8Array<ArrayBuffer>], { type: "application/zip" })), name: `${stamp(new Date())}.zip` });
    }
    setRunning(false);
    setNotice(t("finished", { ok: res.length, total: out.length }));
  };

  const card = "rounded-[22px] border-2 border-ink/10 dark:border-white/15 bg-white/70 dark:bg-night-2/60 p-5";
  return (
    <div className="mt-10 pb-16 grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
      <p className="sr-only" aria-live="polite">{notice}</p>
      <aside className="flex flex-col gap-6 min-w-0">
        <section aria-labelledby="presets-h">
          <h2 id="presets-h" className="font-display text-lg font-semibold flex items-center gap-2"><Sparkles className="size-5 text-heart" aria-hidden />{t("ready")}</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {PRESETS.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => load(p)} data-testid={`preset-${p.id}`}
                  className="w-full text-start rounded-2xl border-2 border-ink/10 dark:border-white/15 px-4 py-3 hover:border-heart transition-colors">
                  <span className="block font-semibold">{t(`presets.${p.id}`)}</span>
                  <span className="mt-1 block text-xs text-ink/70 dark:text-white/65">{p.steps.map((s) => name(s.tool)).join(" → ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="mine-h">
          <h2 id="mine-h" className="font-display text-lg font-semibold flex items-center gap-2"><Layers className="size-5 text-heart" aria-hidden />{t("mine")}</h2>
          {saved.length ? (
            <ul className="mt-3 flex flex-col gap-2">
              {saved.map((f) => (
                <li key={f.id} className="flex items-center gap-1 rounded-2xl bg-blush/70 dark:bg-night-2 ps-4 pe-1 py-1">
                  <button type="button" onClick={() => load(f)} className="min-w-0 flex-1 text-start py-2">
                    <span className="block font-semibold truncate">{f.name}</span>
                    <span className="block text-xs text-ink/70 dark:text-white/65">{t("stepsCount", { count: f.steps.length })}</span>
                  </button>
                  <button type="button" onClick={() => forget(f.id)} aria-label={t("forget", { name: f.name })} title={t("forget", { name: f.name })}
                    className="size-9 grid place-items-center rounded-full hover:bg-white dark:hover:bg-night"><X className="size-4" aria-hidden /></button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-2 text-sm text-ink/70 dark:text-white/65">{t("none")}</p>}
        </section>
      </aside>

      <div className="flex flex-col gap-6 min-w-0">
        <section aria-labelledby="build-h" className={card}>
          <h2 id="build-h" className="font-display text-xl font-semibold">{t("build")}</h2>
          <div className="mt-4 flex flex-wrap gap-2 items-end">
            <label className="flex-1 min-w-48 flex flex-col gap-1 text-sm font-medium">{t("name")}
              <input value={flow.name} onChange={(e) => setFlow((f) => ({ ...f, name: e.target.value }))} placeholder={t("namePlaceholder")} maxLength={80}
                className="h-11 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 outline-none focus:border-heart" />
            </label>
            <button type="button" onClick={save} className="h-11 inline-flex items-center gap-2 rounded-full bg-ink text-white dark:bg-white dark:text-ink px-5 font-semibold">
              <Save className="size-4" aria-hidden />{t("save")}
            </button>
          </div>

          <ol className="mt-5 flex flex-col gap-3">
            {flow.steps.map((s, i) => {
              const Icon = s.tool === SCAN ? TOOL_ICONS["scan-to-pdf"] : TOOL_ICONS[s.tool];
              const tool = getTool(s.tool);
              const bad = invalid && invalid.step === i;
              const st = states.length === 1 ? states[0][i] : undefined;
              return (
                <li key={`${i}-${s.tool}`} data-testid="flow-step" className={`relative rounded-2xl border-2 p-4 ${bad ? "border-heart-deep dark:border-coral" : "border-ink/10 dark:border-white/15"}`}>
                  <div className="flex items-center gap-3">
                    <span className="size-9 shrink-0 grid place-items-center rounded-xl hero-wash text-white font-bold tabular-nums">{i + 1}</span>
                    {Icon && <Icon className="size-5 shrink-0 text-heart-deep dark:text-coral" aria-hidden />}
                    <span className="min-w-0 flex-1 font-semibold truncate">{name(s.tool)}</span>
                    {st && <StateIcon s={st} label={t(`state.${st}`)} />}
                    <button type="button" disabled={i === 0} onClick={() => setSteps((l) => { const n = [...l]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })} aria-label={t("up", { n: i + 1 })} className="size-8 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
                    <button type="button" disabled={i === flow.steps.length - 1} onClick={() => setSteps((l) => { const n = [...l]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })} aria-label={t("down", { n: i + 1 })} className="size-8 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
                    <button type="button" onClick={() => setSteps((l) => l.filter((_, j) => j !== i))} aria-label={t("removeStep", { n: i + 1 })} className="size-8 grid place-items-center rounded-full hover:bg-blush dark:hover:bg-night text-heart-deep dark:text-coral"><Trash2 className="size-4" aria-hidden /></button>
                  </div>
                  {tool && tool.fields.length > 0 && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {tool.fields.map((f) => <FieldInput key={f.name} f={f} id={`s${i}-${f.name}`} value={s.values[f.name] ?? ""} onChange={(v) => setSteps((l) => l.map((x, j) => (j === i ? { ...x, values: { ...x.values, [f.name]: v } } : x)))} />)}
                    </div>
                  )}
                  {bad && <p role="alert" className="mt-2 text-sm font-medium text-heart-deep dark:text-coral">{t(`invalid.${invalid.code}`)}</p>}
                </li>
              );
            })}
          </ol>
          {invalid?.code === "empty" && <p className="mt-3 text-sm text-ink/70 dark:text-white/65">{t("invalid.empty")}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <label htmlFor="add-step" className="sr-only">{t("addStep")}</label>
            <select id="add-step" value={adding} onChange={(e) => setAdding(e.target.value)}
              className="h-11 min-w-0 flex-1 rounded-xl border-2 border-ink/15 dark:border-white/20 bg-transparent px-3 dark:[&>option]:bg-night">
              <option value="">{t("pickStep")}</option>
              {STEP_TOOLS.map((id) => <option key={id} value={id}>{name(id)}</option>)}
            </select>
            <button type="button" disabled={!adding} onClick={() => { setSteps((l) => [...l, step(adding)]); setAdding(""); }}
              className="h-11 inline-flex items-center gap-2 rounded-full border-2 border-ink/15 dark:border-white/20 px-5 font-semibold hover:border-heart disabled:opacity-40">
              <Plus className="size-4" aria-hidden />{t("addStep")}
            </button>
          </div>
        </section>

        <section aria-labelledby="run-h" className="rounded-[22px] bg-blush/60 dark:bg-night-2 p-5 sm:p-6 flex flex-col gap-4">
          <h2 id="run-h" className="font-display text-xl font-semibold">{t("run")}</h2>
          <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); setFiles(Array.from(e.dataTransfer.files).slice(0, 50)); clearRun(); }}
            className="rounded-2xl border-2 border-dashed border-ink/25 dark:border-white/25 p-5 flex flex-wrap items-center gap-4">
            <FileUp className="size-8 text-heart-deep dark:text-coral" strokeWidth={1.6} aria-hidden />
            <p className="flex-1 min-w-40 text-sm">{files.length ? t("filesChosen", { count: files.length }) : t("drop")}</p>
            <button type="button" onClick={() => input.current?.click()} className="rounded-full bg-ink text-white dark:bg-white dark:text-ink px-5 py-2.5 font-semibold">{t("choose")}</button>
            <input ref={input} type="file" multiple accept={flowAccept(flow.steps)} className="sr-only" tabIndex={-1} aria-hidden data-testid="file-input"
              onChange={(e) => { setFiles(Array.from(e.target.files ?? []).slice(0, 50)); clearRun(); e.target.value = ""; }} />
          </div>
          {files.length > 1 && firstMulti && (
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="sr-only">{t("mode")}</legend>
              <label className="flex items-center gap-2"><input type="radio" name="mode" checked={together} onChange={() => setTogether(true)} className="size-4 accent-heart" />{t("together")}</label>
              <label className="flex items-center gap-2"><input type="radio" name="mode" checked={!together} onChange={() => setTogether(false)} className="size-4 accent-heart" />{t("batch")}</label>
            </fieldset>
          )}
          {batch && <p className="text-sm text-ink/70 dark:text-white/65">{t("batchHint", { count: files.length })}</p>}
          <button type="button" onClick={run} disabled={running || !!invalid || !files.length}
            className="self-start inline-flex items-center gap-2 rounded-full hero-wash text-white px-7 py-4 text-lg font-semibold shadow-lg shadow-heart/25 disabled:opacity-50">
            {running ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Play className="size-5" aria-hidden />} {t("start", { count: flow.steps.length })}
          </button>

          {states.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="progress">
                <caption className="sr-only">{t("progress")}</caption>
                <thead><tr><th scope="col" className="text-start font-semibold pb-2 pe-3">{t("file")}</th>{flow.steps.map((s, i) => <th key={i} scope="col" className="font-semibold pb-2 px-1 text-center" title={name(s.tool)}>{i + 1}</th>)}</tr></thead>
                <tbody>
                  {states.map((row, f) => (
                    <tr key={f} className="border-t border-ink/10 dark:border-white/10">
                      <th scope="row" className="text-start font-medium py-2 pe-3 max-w-48 truncate">{batch ? files[f].name : t("filesChosen", { count: files.length })}
                        {errors[f] && <span role="alert" className="block text-xs font-medium text-heart-deep dark:text-coral">{errors[f]}</span>}
                      </th>
                      {row.map((s, i) => <td key={i} className="text-center px-1"><StateIcon s={s} label={`${name(flow.steps[i].tool)}: ${t(`state.${s}`)}`} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!running && (results.length > 0 || zipped) && (
            <div className="flex flex-wrap gap-3" aria-live="polite">
              {zipped && (
                <a href={zipped.url} download={zipped.name} className="inline-flex items-center gap-2 rounded-full bg-heart-deep text-white px-6 py-3.5 font-semibold">
                  <Download className="size-5" aria-hidden /> {t("downloadAll", { count: results.length })}
                </a>
              )}
              {results.map((r) => (
                <a key={r.url} href={r.url} download={r.name} className="inline-flex max-w-full items-center gap-2 rounded-full hero-wash text-white px-6 py-3.5 font-semibold break-all">
                  <Download className="size-5 shrink-0" aria-hidden /> {t("download", { file: r.name })}
                </a>
              ))}
            </div>
          )}
          <p className="text-sm text-ink/70 dark:text-white/65">{t("privacy")}</p>
        </section>
      </div>
    </div>
  );
}

function StateIcon({ s, label }: { s: StepState; label: string }) {
  const c = "size-5 inline-block";
  return (
    <span title={label} aria-label={label} role="img" data-state={s} className="inline-grid place-items-center">
      {s === "running" ? <Loader2 className={`${c} animate-spin text-heart`} aria-hidden />
        : s === "done" ? <Check className={`${c} text-emerald-600 dark:text-emerald-400`} aria-hidden />
        : s === "error" ? <CircleAlert className={`${c} text-heart-deep dark:text-coral`} aria-hidden />
        : <span className="size-2.5 rounded-full bg-ink/20 dark:bg-white/25" aria-hidden />}
    </span>
  );
}

function FieldInput({ f, id, value, onChange }: { f: Field; id: string; value: string; onChange: (v: string) => void }) {
  const t = useTranslations("fields");
  const cls = "h-10 w-full rounded-xl border-2 border-ink/15 dark:border-white/20 bg-white dark:bg-night px-3 outline-none focus:border-heart";
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-medium">{t(`${f.name}.label`)}
      {f.kind === "select"
        ? <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cls}>{f.choices.map((c) => <option key={c} value={c}>{t(`${f.name}.${choiceKey(c)}`)}</option>)}</select>
        : <input id={id} type={f.kind === "number" ? "number" : f.kind === "password" ? "password" : "text"} value={value} onChange={(e) => onChange(e.target.value)} required={f.required} autoComplete={f.kind === "password" ? "new-password" : "off"} className={cls} />}
    </label>
  );
}
