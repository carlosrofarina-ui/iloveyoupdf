import {
  BlendMode, LineCapStyle, PDFCheckBox, PDFDocument, PDFDropdown, PDFOptionList, PDFRadioGroup, PDFTextField, StandardFonts, rgb,
  concatTransformationMatrix, popGraphicsState, pushGraphicsState, type PDFFont, type PDFImage, type PDFPage,
} from "pdf-lib";
import { pageGeom } from "@/lib/sign/pdf";
import { viewSize, viewToPdf, type PageGeom } from "@/lib/sign/geometry";
import { LINE_HEIGHT, hexRgb, type EditObj, type FieldValue, type FontId, type FormField } from "./model";

const color = (hex: string) => rgb(...hexRgb(hex));
const STD: Record<FontId, [StandardFonts, StandardFonts]> = {
  helvetica: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  times: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  courier: [StandardFonts.Courier, StandardFonts.CourierBold],
};
/** Ascent used to place the first baseline under the top of a text box (fraction of the font size). */
export const ASCENT = 0.9;

/**
 * `cm` that turns "upright view space" (points, origin at the displayed bottom-left, y up)
 * into PDF user space, so everything is drawn as the page is seen, whatever its /Rotate.
 */
export function viewMatrix(g: PageGeom): [number, number, number, number, number, number] {
  const { height: H } = viewSize(g);
  const p = (u: number, w: number) => viewToPdf(g, u, H - w);
  const o = p(0, 0), ex = p(1, 0), ey = p(0, 1);
  return [ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y];
}

/** Box of an object in upright view points. */
export function viewBox(g: PageGeom, o: { x: number; y: number; w: number; h: number }) {
  const { width: W, height: H } = viewSize(g);
  const w = o.w * W, h = o.h * H, x = o.x * W, top = H - o.y * H;
  return { x, y: top - h, w, h, top };
}

/** Bytes of a data: URL. */
const dataBytes = (url: string) => {
  const b64 = url.split(",")[1] ?? "";
  return typeof atob === "function" ? Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(b64, "base64"));
};

export interface DrawExtras {
  /** text objects the standard fonts can't encode, pre-rendered as PNG data URLs (by id) */
  textImages?: Record<number, string>;
}

async function drawObj(doc: PDFDocument, page: PDFPage, o: EditObj, fonts: Map<string, PDFFont>, images: Map<string, PDFImage>, extras: DrawExtras) {
  const g = pageGeom(page);
  const b = viewBox(g, o);
  const image = async (url: string) => {
    let img = images.get(url);
    if (!img) {
      const bytes = dataBytes(url);
      img = url.startsWith("data:image/png") ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      images.set(url, img);
    }
    page.drawImage(img, { x: b.x, y: b.y, width: b.w, height: b.h });
  };
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...viewMatrix(g)));
  switch (o.kind) {
    case "text": {
      const key = `${o.font}${o.bold ? "-b" : ""}`;
      let font = fonts.get(key);
      if (!font) { font = await doc.embedFont(STD[o.font][o.bold ? 1 : 0]); fonts.set(key, font); }
      let ok = true;
      try { font.encodeText(o.text.replace(/\n/g, "")); } catch { ok = false; }
      if (ok) {
        page.drawText(o.text, { x: b.x, y: b.top - o.size * ASCENT, size: o.size, font, color: color(o.color), lineHeight: o.size * LINE_HEIGHT });
      } else if (extras.textImages?.[o.id]) await image(extras.textImages[o.id]);
      break;
    }
    case "image": await image(o.url); break;
    case "rect":
      page.drawRectangle({ x: b.x, y: b.y, width: b.w, height: b.h, borderColor: color(o.color), borderWidth: o.width, color: o.fill ? color(o.fill) : undefined });
      break;
    case "ellipse":
      page.drawEllipse({ x: b.x + b.w / 2, y: b.y + b.h / 2, xScale: b.w / 2, yScale: b.h / 2, borderColor: color(o.color), borderWidth: o.width, color: o.fill ? color(o.fill) : undefined });
      break;
    case "line": case "arrow": {
      const start = o.flip ? { x: b.x, y: b.y } : { x: b.x, y: b.top }, end = o.flip ? { x: b.x + b.w, y: b.top } : { x: b.x + b.w, y: b.y };
      const line = { thickness: o.width, color: color(o.color), lineCap: LineCapStyle.Round };
      page.drawLine({ start, end, ...line });
      if (o.kind === "arrow") {
        const a = Math.atan2(end.y - start.y, end.x - start.x), len = Math.max(8, o.width * 4);
        for (const s of [1, -1]) {
          const t = a + Math.PI + (s * Math.PI) / 7;
          page.drawLine({ start: end, end: { x: end.x + len * Math.cos(t), y: end.y + len * Math.sin(t) }, ...line });
        }
      }
      break;
    }
    case "ink":
      for (const s of o.strokes) {
        if (!s.length) continue;
        const path = s.map(([px, py], i) => `${i ? "L" : "M"}${(px * b.w).toFixed(2)} ${(py * b.h).toFixed(2)}`).join(" ") + (s.length === 1 ? " l0.01 0" : "");
        page.drawSvgPath(path, { x: b.x, y: b.top, borderColor: color(o.color), borderWidth: o.width, borderLineCap: LineCapStyle.Round });
      }
      break;
    case "highlight":
      page.drawRectangle({ x: b.x, y: b.y, width: b.w, height: b.h, color: color(o.color), opacity: 0.4, blendMode: BlendMode.Multiply });
      break;
    case "underline": case "strike": {
      const th = Math.max(0.75, b.h * 0.07), y = o.kind === "underline" ? b.y + th / 2 : b.y + b.h * 0.45;
      page.drawLine({ start: { x: b.x, y }, end: { x: b.x + b.w, y }, thickness: th, color: color(o.color) });
      break;
    }
  }
  page.pushOperators(popGraphicsState());
}

/** Lists the AcroForm fields a user can fill. */
export async function readFields(input: Uint8Array | ArrayBuffer): Promise<FormField[]> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  const out: FormField[] = [];
  for (const f of doc.getForm().getFields()) {
    const base = { name: f.getName(), readOnly: f.isReadOnly() };
    if (f instanceof PDFTextField) out.push({ ...base, type: "text", value: f.getText() ?? "", multiline: f.isMultiline() });
    else if (f instanceof PDFCheckBox) out.push({ ...base, type: "checkbox", value: f.isChecked() });
    else if (f instanceof PDFRadioGroup) out.push({ ...base, type: "radio", value: f.getSelected() ?? "", options: f.getOptions() });
    else if (f instanceof PDFDropdown) out.push({ ...base, type: "dropdown", value: f.getSelected()[0] ?? "", options: f.getOptions() });
    else if (f instanceof PDFOptionList) out.push({ ...base, type: "list", value: f.getSelected(), options: f.getOptions() });
  }
  return out;
}

function fill(doc: PDFDocument, values: Record<string, FieldValue>) {
  const form = doc.getForm();
  for (const [name, v] of Object.entries(values)) {
    let f;
    try { f = form.getField(name); } catch { continue; }
    if (f instanceof PDFTextField) f.setText(String(v ?? ""));
    else if (f instanceof PDFCheckBox) { if (v === true) f.check(); else f.uncheck(); }
    else if (f instanceof PDFRadioGroup) { if (v) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFDropdown) { if (v) f.select(String(v)); else f.clear(); }
    else if (f instanceof PDFOptionList) { const list = (Array.isArray(v) ? v : [String(v)]).filter(Boolean); if (list.length) f.select(list); else f.clear(); }
  }
}

/** Fills the form, paints every object on its page and returns the new PDF. */
export async function applyEdits(input: Uint8Array | ArrayBuffer, objs: EditObj[], values: Record<string, FieldValue> = {}, opts: { flatten?: boolean } & DrawExtras = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.load(input, { ignoreEncryption: true });
  if (Object.keys(values).length) {
    fill(doc, values);
    const form = doc.getForm();
    if (opts.flatten) form.flatten();
  }
  const pages = doc.getPages();
  const fonts = new Map<string, PDFFont>(), images = new Map<string, PDFImage>();
  for (const o of objs) {
    const page = pages[o.page];
    if (page) await drawObj(doc, page, o, fonts, images, opts);
  }
  return doc.save();
}

/** Test/fixture helper: a page with one field of each kind. */
export async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const form = doc.getForm();
  const label = (s: string, y: number) => page.drawText(s, { x: 50, y: y + 6, size: 12, font });
  label("Nome", 760); form.createTextField("nome").addToPage(page, { x: 160, y: 755, width: 300, height: 24 });
  label("Aceito", 710); form.createCheckBox("aceito").addToPage(page, { x: 160, y: 708, width: 18, height: 18 });
  label("Plano", 660);
  const r = form.createRadioGroup("plano");
  r.addOptionToPage("basico", page, { x: 160, y: 658, width: 18, height: 18 });
  r.addOptionToPage("pro", page, { x: 220, y: 658, width: 18, height: 18 });
  label("Estado", 610);
  const d = form.createDropdown("estado"); d.addOptions(["SP", "RJ", "MG"]); d.addToPage(page, { x: 160, y: 605, width: 120, height: 24 });
  label("Cores", 540);
  const l = form.createOptionList("cores"); l.addOptions(["azul", "verde", "vermelho"]); l.addToPage(page, { x: 160, y: 500, width: 120, height: 60 });
  return doc.save();
}

