import type { Asset } from "./browser";
import type { Placement } from "./geometry";

/** A placed signature/text, as kept in the editor and in the local draft. */
export interface Obj extends Placement { id: number; page: number; asset: Asset }

export interface Draft { name: string; objs: Obj[]; at: number }

const PREFIX = "ilyp.sign.draft.";
const MAX_AGE = 30 * 86400e3;
export const draftKey = (hash: string) => PREFIX + hash;

const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Only the placements are stored, on this device: never the PDF itself. */
export const serializeDraft = (name: string, pages: number, objs: Obj[], at = Date.now()) =>
  JSON.stringify({ v: 1, at, pages, name, objs });

export function parseDraft(raw: string | null, pages: number, now = Date.now()): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    if (d?.v !== 1 || d.pages !== pages || !num(d.at, 0, Infinity) || now - d.at > MAX_AGE || !Array.isArray(d.objs) || !d.objs.length) return null;
    const ok = (d.objs as Obj[]).every((o) =>
      num(o?.page, 0, pages - 1) && Number.isInteger(o.page) && num(o.id, 0, Infinity) &&
      [o.x, o.y, o.w, o.h].every((v) => num(v, -1, 2)) && num(o.angle, -360, 360) &&
      typeof o.asset?.url === "string" && o.asset.url.startsWith("data:image/png;base64,") &&
      num(o.asset.w, 0, Infinity) && num(o.asset.h, 0, Infinity) && (o.asset.kind === "sig" || o.asset.kind === "text"));
    return ok ? { name: String(d.name ?? ""), objs: d.objs, at: d.at } : null;
  } catch {
    return null;
  }
}

/** SHA-256 of the file, hex: identifies "the same file" across reloads without uploading it. */
export async function fileHash(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function loadDraft(hash: string, pages: number): Draft | null {
  try { return parseDraft(localStorage.getItem(draftKey(hash)), pages); } catch { return null; }
}

export function storeDraft(hash: string, name: string, pages: number, objs: Obj[]) {
  try {
    if (objs.length) localStorage.setItem(draftKey(hash), serializeDraft(name, pages, objs));
    else localStorage.removeItem(draftKey(hash));
  } catch { /* storage full or disabled: the draft is a convenience */ }
}

export function dropDraft(hash: string) {
  try { localStorage.removeItem(draftKey(hash)); } catch { /* ignore */ }
}
