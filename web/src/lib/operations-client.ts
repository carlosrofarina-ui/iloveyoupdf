import { loadMe } from "@/components/account/useMe";
import { getTool } from "@/lib/tools";

export interface OperationInput {
  tool: string;
  fileNames: string[];
  options: Record<string, string>;
  inputSize: number;
  outputSize: number;
  status: "succeeded" | "partial" | "failed";
}

/** Records a finished operation in the signed-in user's history; returns its id (null without an account). */
export async function recordOperation(op: OperationInput): Promise<string | null> {
  try {
    const me = await loadMe();
    if (!me.user) return null;
    const r = await fetch("/api/operations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(op) });
    return r.ok ? ((await r.json()) as { operation: { id: string } }).operation.id : null;
  } catch {
    return null;
  }
}

export async function linkOperationFile(opId: string, fileId: string) {
  await fetch(`/api/operations/${opId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fileId }) }).catch(() => {});
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = (tool: string) => `ilyp:draft:${tool}`;
const DRAFT_DAYS = 30;

/** Options that differ from the defaults, without passwords: what is worth keeping as a draft. */
export function draftOf(toolId: string, values: Record<string, string>): Record<string, string> {
  const tool = getTool(toolId);
  if (!tool) return {};
  const out: Record<string, string> = {};
  for (const f of tool.fields) {
    if (f.kind === "password") continue;
    const v = values[f.name];
    if (typeof v !== "string" || v === (f.default ?? "")) continue;
    if (f.kind === "select" && !f.choices.includes(v)) continue;
    out[f.name] = v;
  }
  return out;
}

/** Saves the form options of a tool locally (no account needed); an all-default form clears the draft. */
export function saveDraft(store: Store, toolId: string, values: Record<string, string>, now = Date.now()) {
  const d = draftOf(toolId, values);
  try {
    if (Object.keys(d).length) store.setItem(KEY(toolId), JSON.stringify({ at: now, values: d }));
    else store.removeItem(KEY(toolId));
  } catch {
    // storage full or blocked: drafts are best effort
  }
}

export function loadDraft(store: Store, toolId: string, now = Date.now()): Record<string, string> | null {
  try {
    const raw = store.getItem(KEY(toolId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; values?: Record<string, string> };
    if (!parsed.values || typeof parsed.at !== "number" || now - parsed.at > DRAFT_DAYS * 86_400_000) {
      store.removeItem(KEY(toolId));
      return null;
    }
    const clean = draftOf(toolId, parsed.values);
    return Object.keys(clean).length ? clean : null;
  } catch {
    return null;
  }
}

export const clearDraft = (store: Store, toolId: string) => { try { store.removeItem(KEY(toolId)); } catch { /* ignore */ } };
