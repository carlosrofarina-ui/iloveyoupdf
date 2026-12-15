import {
  PDFCheckBox, PDFDict, PDFDocument, PDFDropdown, PDFName, PDFOptionList, PDFRadioGroup, PDFRef, PDFSignature, PDFStream,
  PDFString, PDFHexString, PDFTextField, StandardFonts, degrees, drawRectangle, rgb, type PDFField, type PDFForm, type PDFPage,
} from "pdf-lib";
import { pageGeom } from "@/lib/sign/pdf";
import { viewSize, viewToPdf, type PageGeom } from "@/lib/sign/geometry";
import { isDateScript, uniqueName, type Box, type FieldValue, type FormInfo, type NewField, type Widget } from "./model";

export interface PdfRect { x: number; y: number; width: number; height: number }

/** PDF user-space point → displayed point (points, origin top-left, y down). Inverse of viewToPdf. */
function pdfToView(g: PageGeom, x: number, y: number): { u: number; v: number } {
  switch (g.rotate) {
    case 90: return { u: y - g.y0, v: x - g.x0 };
    case 180: return { u: g.x0 + g.width - x, v: y - g.y0 };
    case 270: return { u: g.y0 + g.height - y, v: g.x0 + g.width - x };
    default: return { u: x - g.x0, v: g.y0 + g.height - y };
  }
}

/** A box in page fractions (displayed page) → the axis-aligned PDF rectangle under it. */
export function viewToPdfRect(g: PageGeom, b: Box): PdfRect {
  const s = viewSize(g);
  const a = viewToPdf(g, b.x * s.width, b.y * s.height), c = viewToPdf(g, (b.x + b.w) * s.width, (b.y + b.h) * s.height);
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { x: r(Math.min(a.x, c.x)), y: r(Math.min(a.y, c.y)), width: r(Math.abs(c.x - a.x)), height: r(Math.abs(c.y - a.y)) };
}

/** A PDF rectangle → box in page fractions of the displayed page. */
export function pdfRectToView(g: PageGeom, r: PdfRect): Box {
  const s = viewSize(g);
  const a = pdfToView(g, r.x, r.y), c = pdfToView(g, r.x + r.width, r.y + r.height);
  return { x: Math.min(a.u, c.u) / s.width, y: Math.min(a.v, c.v) / s.height, w: Math.abs(c.u - a.u) / s.width, h: Math.abs(c.v - a.v) / s.height };
}

const text = (o: unknown): string =>
  o instanceof PDFString || o instanceof PDFHexString ? o.decodeText()
    : o instanceof PDFStream ? new TextDecoder("latin1").decode((o as unknown as { getContents(): Uint8Array }).getContents?.() ?? new Uint8Array())
      : "";

/** Does the field's format/keystroke action format a date? */
function isDate(f: PDFField): boolean {
  const aa = f.acroField.dict.lookup(PDFName.of("AA"));
  if (!(aa instanceof PDFDict)) return false;
  return ["F", "K"].some((k) => {
    const a = aa.lookup(PDFName.of(k));
    return a instanceof PDFDict && isDateScript(text(a.lookup(PDFName.of("JS"))));
  });
}

function widgetsOf(doc: PDFDocument, f: PDFField, options?: string[]): Widget[] {
  const pages = doc.getPages();
  const byRef = new Map(pages.map((p, i) => [p.ref.toString(), i]));
  const widgets = f.acroField.getWidgets();
  return widgets.flatMap((w, i) => {
    let page = -1;
    const p = w.P();
    if (p instanceof PDFRef) page = byRef.get(p.toString()) ?? -1;
    if (page < 0) {
      const ref = doc.context.getObjectRef(w.dict);
      page = pages.findIndex((pg) => pg.node.Annots()?.asArray().some((a) => ref && a instanceof PDFRef && a.toString() === ref.toString()));
    }
    if (page < 0) return [];
    const box = pdfRectToView(pageGeom(pages[page]), w.getRectangle());
    const on = w.getOnValue()?.decodeText();
    const option = options ? (widgets.length === options.length ? options[i] : on) : undefined;
    return [{ page, ...box, ...(option !== undefined && { option }) }];
  });
}

/** Every field of the PDF's AcroForm: kind, value, required/read-only flags and widget positions. */
export async function readForm(input: Uint8Array | ArrayBuffer): Promise<FormInfo[]> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  const out: FormInfo[] = [];
  for (const f of doc.getForm().getFields()) {
    const base = { name: f.getName(), required: f.isRequired(), readOnly: f.isReadOnly() };
    let info: Omit<FormInfo, "widgets"> | null = null;
    let options: string[] | undefined;
    if (f instanceof PDFTextField) info = { ...base, type: isDate(f) ? "date" : "text", value: f.getText() ?? "", multiline: f.isMultiline() };
    else if (f instanceof PDFCheckBox) info = { ...base, type: "checkbox", value: f.isChecked() };
    else if (f instanceof PDFRadioGroup) { options = f.getOptions(); info = { ...base, type: "radio", value: f.getSelected() ?? "", options }; }
    else if (f instanceof PDFDropdown) info = { ...base, type: "dropdown", value: f.getSelected()[0] ?? "", options: f.getOptions() };
    else if (f instanceof PDFOptionList) info = { ...base, type: "list", value: f.getSelected(), options: f.getOptions() };
    else if (f instanceof PDFSignature) info = { ...base, type: "signature", value: "" };
    if (info) out.push({ ...info, widgets: widgetsOf(doc, f, options) });
  }
  return out;
}

function setValues(form: PDFForm, values: Record<string, FieldValue>) {
  for (const [name, v] of Object.entries(values)) {
    let f: PDFField;
    try { f = form.getField(name); } catch { continue; }
    if (f.isReadOnly()) continue;
    if (f instanceof PDFTextField) f.setText(String(v ?? "") || undefined);
    else if (f instanceof PDFCheckBox) { if (v === true) f.check(); else f.uncheck(); }
    else if (f instanceof PDFRadioGroup) { if (v && f.getOptions().includes(String(v))) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFDropdown) { if (v) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFOptionList) { const list = (Array.isArray(v) ? v : [String(v)]).filter(Boolean); if (list.length) f.select(list); else f.clear(); }
  }
}

/** Thrown when a value has characters the standard PDF fonts can't draw and the form must be flattened. */
export class UnsupportedText extends Error {}

/**
 * Fills the form and returns the new PDF. With `flatten`, the values are burnt into the pages
 * and the fields removed (not editable any more).
 */
export async function fillForm(input: Uint8Array | ArrayBuffer, values: Record<string, FieldValue>, opts: { flatten?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  const form = doc.getForm();
  setValues(form, values);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  try {
    form.updateFieldAppearances(font);
  } catch {
    // e.g. CJK/Arabic in a field: viewers draw it themselves (NeedAppearances), but it can't be flattened
    if (opts.flatten) throw new UnsupportedText();
    form.acroForm.dict.set(PDFName.of("NeedAppearances"), doc.context.obj(true));
    return doc.save({ updateFieldAppearances: false });
  }
  if (opts.flatten) {
    // signature fields have no value to keep: drop them so flatten doesn't need an appearance
    for (const f of form.getFields()) if (f instanceof PDFSignature && !f.acroField.getWidgets().some((w) => w.getAppearances()?.normal)) form.removeField(f);
    form.flatten({ updateFieldAppearances: false });
  }
  return doc.save({ updateFieldAppearances: false });
}

const DATE = "dd/mm/yyyy";
const js = (doc: PDFDocument, code: string) => doc.context.obj({ S: "JavaScript", JS: PDFString.of(code) });

/** An empty signature field (/FT /Sig) with a visible box, as Acrobat creates it. */
function addSignature(doc: PDFDocument, form: PDFForm, page: PDFPage, r: PdfRect, name: string, required: boolean) {
  const ctx = doc.context;
  const ap = ctx.formXObject(
    drawRectangle({ x: 0.5, y: 0.5, width: r.width - 1, height: r.height - 1, borderWidth: 1, borderColor: rgb(1, 0.176, 0.275), color: rgb(1, 0.89, 0.906), rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0) }),
    { BBox: [0, 0, r.width, r.height] },
  );
  const field = ctx.obj({
    FT: "Sig", T: PDFString.of(name), Type: "Annot", Subtype: "Widget", F: 4, P: page.ref,
    Rect: [r.x, r.y, r.x + r.width, r.y + r.height], AP: { N: ctx.register(ap) }, ...(required && { Ff: 2 }),
  });
  const ref = ctx.register(field);
  page.node.addAnnot(ref);
  form.acroForm.addField(ref);
}

/** Adds the fields drawn in the "Create" tab (existing fields are kept) and returns the new PDF. */
export async function createFields(input: Uint8Array | ArrayBuffer, fields: NewField[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  const form = doc.getForm();
  const pages = doc.getPages();
  const taken = new Set(form.getFields().map((f) => f.getName()));
  const radios = new Map<string, { group: PDFRadioGroup; value: string }>();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const nf of fields) {
    const page = pages[nf.page];
    if (!page) continue;
    const g = pageGeom(page);
    const r = viewToPdfRect(g, nf);
    const at = { ...r, rotate: degrees(g.rotate), font, borderColor: rgb(0.106, 0.145, 0.224), borderWidth: 1, backgroundColor: rgb(1, 1, 1) };
    const name = nf.kind === "radio" && radios.has(nf.name) ? nf.name : uniqueName(nf.name.trim() || nf.kind, taken);
    taken.add(name);
    let field: PDFField | null = null;
    switch (nf.kind) {
      case "text": case "date": {
        const t = form.createTextField(name);
        if (nf.value) t.setText(nf.value);
        if (nf.kind === "date") {
          t.acroField.dict.set(PDFName.of("AA"), doc.context.obj({ K: js(doc, `AFDate_KeystrokeEx("${DATE}");`), F: js(doc, `AFDate_FormatEx("${DATE}");`) }));
          t.setMaxLength(DATE.length);
        }
        t.addToPage(page, at);
        field = t;
        break;
      }
      case "checkbox": {
        const c = form.createCheckBox(name);
        c.addToPage(page, at);
        if (nf.value === "true") c.check();
        field = c;
        break;
      }
      case "radio": {
        let entry = radios.get(name);
        if (!entry) { entry = { group: form.createRadioGroup(name), value: "" }; radios.set(name, entry); }
        entry.group.addOptionToPage(nf.option || String(entry.group.getOptions().length + 1), page, at);
        if (nf.value) entry.value = nf.value;
        field = entry.group;
        break;
      }
      case "dropdown": {
        const d = form.createDropdown(name);
        const opts = nf.options.map((o) => o.trim()).filter(Boolean);
        if (opts.length) d.addOptions(opts);
        if (nf.value && opts.includes(nf.value)) d.select(nf.value);
        d.addToPage(page, at);
        field = d;
        break;
      }
      case "signature":
        addSignature(doc, form, page, r, name, nf.required);
        break;
    }
    // pdf-lib pads/rotates the rect it is given: pin the widget exactly where the box was drawn
    field?.acroField.getWidgets().at(-1)?.setRectangle(r);
    if (field && nf.required) field.enableRequired();
  }
  for (const { group, value } of radios.values()) if (value && group.getOptions().includes(value)) group.select(value);
  form.updateFieldAppearances(font);
  // keep viewers from drawing the old appearance over our new ones
  form.acroForm.dict.delete(PDFName.of("NeedAppearances"));
  return doc.save({ updateFieldAppearances: false });
}
