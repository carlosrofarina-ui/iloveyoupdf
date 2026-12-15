/**
 * "Formulários PDF": fill an AcroForm, or create one over an existing PDF.
 *
 * Positions are page fractions of the page as displayed (after /Rotate), origin top-left —
 * the same "view" space as the signer and the editor (see lib/sign/geometry).
 */
import type { FieldValue } from "@/lib/edit/model";

export type { FieldValue };
export type FormKind = "text" | "checkbox" | "radio" | "dropdown" | "list" | "date" | "signature";
/** Kinds the "Create" tab can add. */
export type NewKind = Exclude<FormKind, "list">;
export const NEW_KINDS: NewKind[] = ["text", "checkbox", "radio", "dropdown", "date", "signature"];

export interface Box { x: number; y: number; w: number; h: number }
export interface Widget extends Box {
  page: number;
  /** radio: the export value this button selects */
  option?: string;
}
export interface FormInfo {
  name: string;
  type: FormKind;
  value: FieldValue;
  required: boolean;
  readOnly: boolean;
  options?: string[];
  multiline?: boolean;
  widgets: Widget[];
}

/** A field drawn in the "Create" tab. Radio buttons with the same name form one group. */
export interface NewField extends Box {
  id: number;
  page: number;
  kind: NewKind;
  name: string;
  required: boolean;
  /** default value: text/date text, "true" for a checked box, the chosen option (radio/dropdown) */
  value: string;
  /** dropdown choices */
  options: string[];
  /** radio: this button's export value */
  option: string;
}

const empty = (v: FieldValue | undefined) =>
  v === undefined || v === false || (Array.isArray(v) ? v.length === 0 : typeof v === "string" && !v.trim());

/** Names of required fields still empty (signature fields are signed elsewhere, so never block). */
export function missingRequired(fields: Pick<FormInfo, "name" | "type" | "required" | "value">[], values: Record<string, FieldValue>): string[] {
  return fields.filter((f) => f.required && f.type !== "signature" && empty(values[f.name] ?? f.value)).map((f) => f.name);
}

/** `base`, or `base_2`, `base_3`… — the first not in `taken`. */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) if (!set.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** Default size of a new field, in points (w, h). */
export const DEFAULT_SIZE: Record<NewKind, [number, number]> = {
  text: [180, 22], checkbox: [16, 16], radio: [16, 16], dropdown: [140, 22], date: [100, 22], signature: [180, 50],
};

export function newField(kind: NewKind, page: number, box: Box, id: number, taken: Iterable<string> = []): NewField {
  return {
    id, page, kind, ...box, name: uniqueName(kind, taken), required: false, value: "",
    options: kind === "dropdown" ? ["1", "2", "3"] : [], option: kind === "radio" ? "1" : "",
  };
}

/** Text fields whose format action is a date (Acrobat's AFDate_*) are shown as dates. */
export const isDateScript = (js: string) => /AFDate_(Format|Keystroke)/.test(js);

/** "dd/mm/yyyy" ↔ the browser's <input type="date"> value "yyyy-mm-dd". */
export const isoToDate = (iso: string) => { const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; };
export const dateToIso = (d: string) => { const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };

export const formsName = (name: string, mode: "fill" | "create") =>
  `${name.replace(/\.[^.]+$/, "") || "documento"}-${mode === "fill" ? "preenchido" : "formulario"}.pdf`;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Move a box, keeping it inside the page. */
export function moveField<T extends Box>(o: T, dx: number, dy: number): T {
  return { ...o, x: clamp(o.x + dx, 0, 1 - o.w), y: clamp(o.y + dy, 0, 1 - o.h) };
}

/** Resize from the bottom-right corner, inside the page and not smaller than `min` (fractions). */
export function resizeField<T extends Box>(o: T, dx: number, dy: number, min = { w: 0.015, h: 0.012 }): T {
  return { ...o, w: clamp(o.w + dx, min.w, 1 - o.x), h: clamp(o.h + dy, min.h, 1 - o.y) };
}
