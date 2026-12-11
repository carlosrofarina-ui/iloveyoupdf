/**
 * Chained workflows: a named list of steps; the output of one step is the input of the next.
 * Pure logic (no DOM) so it can be unit-tested with a fake executor.
 */
import { getTool, type Tool } from "@/lib/tools";

/** "scan" is the browser scanner (photos → cleaned PDF); everything else is a catalog tool. */
export const SCAN = "scan";
export interface Step { tool: string; values: Record<string, string> }
export interface Flow { id: string; name: string; steps: Step[]; preset?: boolean }

type Kind = "pdf" | "image" | "office" | "html" | "other";
const kindOfAccept = (accept: string): Kind =>
  accept.includes("application/pdf") ? "pdf" : accept.startsWith("image/") ? "image" : accept.includes(".htm") ? "html" : "office";

/** Tools that can be a step: one PDF in → one PDF out in the middle, converters at the edges. */
export const STEP_TOOLS = [
  SCAN, "jpg-to-pdf", "word-to-pdf", "powerpoint-to-pdf", "excel-to-pdf", "html-to-pdf",
  "repair-pdf", "unlock-pdf", "rotate-pdf", "ocr-pdf", "compress-pdf", "pdf-to-pdfa", "watermark", "page-numbers", "redact-pdf", "protect-pdf",
  "pdf-to-word", "pdf-to-powerpoint", "pdf-to-excel", "pdf-to-jpg", "extract-text",
] as const;

export function stepIO(id: string): { in: Kind; out: Kind; multi: boolean; tool?: Tool } {
  if (id === SCAN) return { in: "image", out: "pdf", multi: true };
  const tool = getTool(id);
  if (!tool) return { in: "other", out: "other", multi: false };
  return { in: kindOfAccept(tool.accept), out: tool.out === "pdf" ? "pdf" : "other", multi: tool.max > 1, tool };
}

export const defaultValues = (id: string): Record<string, string> =>
  Object.fromEntries((getTool(id)?.fields ?? []).map((f) => [f.name, f.default ?? ""]));
export const step = (tool: string, values: Record<string, string> = {}): Step => ({ tool, values: { ...defaultValues(tool), ...values } });

export type FlowError = { step: number; code: "empty" | "unknown" | "chain" | "missing_field" };

/** Checks that each step can take the previous step's output and that required fields are set. */
export function validate(steps: Step[]): FlowError | null {
  if (!steps.length) return { step: -1, code: "empty" };
  for (let i = 0; i < steps.length; i++) {
    const io = stepIO(steps[i].tool);
    if (io.in === "other" || !(STEP_TOOLS as readonly string[]).includes(steps[i].tool)) return { step: i, code: "unknown" };
    if (i > 0 && (stepIO(steps[i - 1].tool).out !== "pdf" || io.in !== "pdf")) return { step: i, code: "chain" };
    for (const f of io.tool?.fields ?? []) if ("required" in f && f.required && !steps[i].values[f.name]?.trim()) return { step: i, code: "missing_field" };
  }
  return null;
}

/** The files the first step accepts (for the file picker). */
export const flowAccept = (steps: Step[]) =>
  !steps.length ? "application/pdf,.pdf" : steps[0].tool === SCAN ? "image/*" : getTool(steps[0].tool)?.accept ?? "application/pdf,.pdf";

export interface Item { blob: Blob; name: string }
export type Exec = (step: Step, input: Item[], index: number) => Promise<Item>;
export type StepState = "waiting" | "running" | "done" | "error";
export interface Progress { file: number; step: number; state: StepState; code?: string }

export class StepError extends Error {
  constructor(public step: number, public code: string) { super(code); }
}

/** Runs the steps in order on one input (several images/files only for the first step). */
export async function runFlow(input: Item[], steps: Step[], exec: Exec, onProgress: (p: Omit<Progress, "file">) => void = () => {}): Promise<Item> {
  let cur = input;
  for (let i = 0; i < steps.length; i++) {
    onProgress({ step: i, state: "running" });
    try {
      cur = [await exec(steps[i], cur, i)];
    } catch (e) {
      const code = e instanceof Error ? e.message : "upstream";
      onProgress({ step: i, state: "error", code });
      throw new StepError(i, code);
    }
    onProgress({ step: i, state: "done" });
  }
  return cur[0];
}

export type BatchResult = { ok: true; item: Item } | { ok: false; step: number; code: string };

/** Runs the flow once per file; a failing file doesn't stop the others. */
export async function runBatch(files: Item[], steps: Step[], exec: Exec, onProgress: (p: Progress) => void = () => {}): Promise<BatchResult[]> {
  const out: BatchResult[] = [];
  for (let f = 0; f < files.length; f++) {
    try {
      out.push({ ok: true, item: await runFlow([files[f]], steps, exec, (p) => onProgress({ ...p, file: f })) });
    } catch (e) {
      const err = e as StepError;
      out.push({ ok: false, step: err.step ?? 0, code: err.code ?? "upstream" });
    }
  }
  return out;
}

/** Ready-made flows (names come from messages: flows.presets.<id>). */
export const PRESETS: Flow[] = [
  { id: "scan-secure", name: "", preset: true, steps: [step(SCAN), step("ocr-pdf"), step("compress-pdf"), step("protect-pdf")] },
  { id: "photos-searchable", name: "", preset: true, steps: [step("jpg-to-pdf"), step("ocr-pdf"), step("compress-pdf")] },
  { id: "office-archive", name: "", preset: true, steps: [step("word-to-pdf"), step("pdf-to-pdfa")] },
  { id: "share-ready", name: "", preset: true, steps: [step("repair-pdf"), step("compress-pdf"), step("page-numbers")] },
];

const KEY = "ilyp.flows";
type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

/** Saved flows (passwords are never stored). */
export function loadFlows(s: Store | null = store()): Flow[] {
  try {
    const list = JSON.parse(s?.getItem(KEY) ?? "[]") as Flow[];
    return Array.isArray(list) ? list.filter((f) => f && typeof f.name === "string" && Array.isArray(f.steps)) : [];
  } catch { return []; }
}
export function saveFlows(list: Flow[], s: Store | null = store()) {
  const clean = list.map((f) => ({
    id: f.id, name: f.name.trim().slice(0, 80),
    steps: f.steps.map((st) => ({ tool: st.tool, values: Object.fromEntries(Object.entries(st.values).filter(([k]) => getTool(st.tool)?.fields.find((x) => x.name === k)?.kind !== "password")) })),
  }));
  try { s?.setItem(KEY, JSON.stringify(clean.slice(0, 30))); } catch { /* storage full or disabled */ }
}
/** Adds or replaces (by id) a flow and returns the new list. */
export function upsertFlow(list: Flow[], f: Flow): Flow[] {
  const i = list.findIndex((x) => x.id === f.id);
  return i < 0 ? [f, ...list] : list.map((x, j) => (j === i ? f : x));
}

/** Result name: base of the input + "-fluxo" + extension of the last step. */
export function flowName(input: string, outName: string): string {
  const ext = (/\.[a-z0-9]+$/i.exec(outName)?.[0] ?? ".pdf").toLowerCase();
  return `${input.replace(/\.[^.]+$/, "") || "documento"}-iloveyoupdf${ext}`;
}
