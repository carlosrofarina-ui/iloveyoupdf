import { describe, it, expect } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { applyEdits, formPdf, readFields, viewMatrix, ASCENT } from "@/lib/edit/pdf";
import { blankPdf } from "@/lib/sign/pdf";
import {
  amend, boxFromDrag, commit, history, inkBox, redo, resizeBox, undo, winAnsiSafe, editedName, type EditObj, type TextObj,
} from "@/lib/edit/model";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

async function texts(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const page = await doc.getPage(1);
  const c = await page.getTextContent();
  return (c.items as { str: string; transform: number[] }[]).filter((i) => i.str.trim()).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5] }));
}
async function content(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  const c = doc.getPage(0).node.get(PDFName.of("Contents"));
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  return refs.map((r) => {
    const s = doc.context.lookup(r!);
    return s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : "";
  }).join("\n");
}

const text = (o: Partial<TextObj> = {}): TextObj => ({ id: 1, page: 0, kind: "text", x: 0.1, y: 0.1, w: 0.3, h: 0.03, text: "Hello", font: "helvetica", bold: false, size: 20, color: "#1b2539", ...o });

describe("edit: objects land where they were placed", () => {
  it("text is written at the box's top-left (unrotated page)", async () => {
    const out = await applyEdits(await blankPdf([{ width: 600, height: 800 }]), [text()]);
    const [t] = await texts(out);
    expect(t.str).toBe("Hello");
    expect(t.x).toBeCloseTo(60, 1);
    expect(t.y).toBeCloseTo(800 - 80 - 20 * ASCENT, 1);
  });

  it("text on a 90°-rotated page still reads upright at the displayed spot", async () => {
    // displayed page is 800 wide × 600 tall; view (u,v) → pdf (v, u)
    const out = await applyEdits(await blankPdf([{ width: 600, height: 800, rotate: 90 }]), [text({ x: 0.25, y: 0.5 })]);
    const [t] = await texts(out);
    const u = 0.25 * 800, v = 0.5 * 600 + 20 * ASCENT;
    expect(t.x).toBeCloseTo(v, 1);
    expect(t.y).toBeCloseTo(u, 1);
  });

  it("view matrix maps the displayed bottom-left to the right PDF corner", () => {
    expect(viewMatrix({ x0: 0, y0: 0, width: 600, height: 800, rotate: 0 })).toEqual([1, 0, 0, 1, 0, 0]);
    const m = viewMatrix({ x0: 10, y0: 20, width: 600, height: 800, rotate: 180 });
    expect(m.map((n) => Math.round(n))).toEqual([-1, 0, 0, -1, 610, 820]);
  });

  it("shapes, ink, image and markups are drawn with the box geometry", async () => {
    const objs: EditObj[] = [
      { id: 2, page: 0, kind: "rect", x: 0.5, y: 0.5, w: 0.25, h: 0.125, color: "#ff2d46", fill: null, width: 2, flip: false },
      { id: 3, page: 0, kind: "ellipse", x: 0, y: 0, w: 0.5, h: 0.5, color: "#000000", fill: "#ffe3e7", width: 1, flip: false },
      { id: 4, page: 0, kind: "arrow", x: 0.1, y: 0.8, w: 0.2, h: 0.1, color: "#000000", fill: null, width: 3, flip: false },
      { id: 5, page: 0, kind: "ink", x: 0.2, y: 0.2, w: 0.1, h: 0.1, color: "#1d4ed8", width: 2, strokes: [[[0, 0], [1, 1]]] },
      { id: 6, page: 0, kind: "image", x: 0, y: 0.9, w: 0.1, h: 0.1, url: PNG },
      { id: 7, page: 0, kind: "highlight", x: 0.1, y: 0.4, w: 0.5, h: 0.02, color: "#ffe14d" },
      { id: 8, page: 0, kind: "strike", x: 0.1, y: 0.45, w: 0.5, h: 0.02, color: "#d81f37" },
    ];
    const s = await content(await applyEdits(await blankPdf([{ width: 600, height: 800 }]), objs));
    expect(s).toMatch(/1 0 0 1 300 300 cm[\s\S]*?150 100 l/); // rect: x=300, y=800-400-100, 150×100
    expect(s).toMatch(/0 600 m\s+0 489\.5/); // ellipse centred at (150,600), radii 150/200
    expect(s).toMatch(/60 160 m\s+180 80 l/); // arrow shaft (60,160) → (180,80)
    expect(s).toMatch(/1 0 0 1 120 640 cm[\s\S]*?60 80 l/); // ink from the box top-left, y down
    expect(s).toMatch(/60 0 0 80 0 0 cm\s+1 0 0 1 0 0 cm\s+\/Image/); // image 60×80 at the bottom-left
    expect(s).toMatch(/\/GS-\d+ gs[\s\S]*?1 0 0 1 60 464 cm/); // highlight with opacity/multiply
    expect(s).toMatch(/60 431\.2 m\s+360 431\.2 l/); // strike-through across the middle
  });

  it("text the standard fonts can't encode goes in as its pre-rendered image", async () => {
    const o = text({ text: "日本語" });
    expect(winAnsiSafe(o.text)).toBe(false);
    expect(winAnsiSafe("Ação ¿Qué? café €")).toBe(true);
    const s = await content(await applyEdits(await blankPdf([{ width: 600, height: 800 }]), [o], {}, { textImages: { 1: PNG } }));
    expect(s).toMatch(/1 0 0 1 60 696 cm[\s\S]*?180 0 0 24 0 0 cm[\s\S]*?\/Image/);
  });

  it("objects go to their own page", async () => {
    const out = await applyEdits(await blankPdf([{ width: 600, height: 800 }, { width: 600, height: 800 }]), [text({ page: 1, text: "Two" })]);
    const doc = await pdfjs.getDocument({ data: out.slice() }).promise;
    const p1 = await (await doc.getPage(1)).getTextContent(), p2 = await (await doc.getPage(2)).getTextContent();
    expect(p1.items).toHaveLength(0);
    expect((p2.items[0] as { str: string }).str).toBe("Two");
  });
});

describe("edit: AcroForm", () => {
  it("reads every fillable field", async () => {
    const f = await readFields(await formPdf());
    expect(f.map((x) => [x.name, x.type])).toEqual([["nome", "text"], ["aceito", "checkbox"], ["plano", "radio"], ["estado", "dropdown"], ["cores", "list"]]);
    expect(f.find((x) => x.name === "plano")!.options).toEqual(["basico", "pro"]);
  });

  it("filled values stay in the saved PDF", async () => {
    const out = await applyEdits(await formPdf(), [], { nome: "Maria Silva", aceito: true, plano: "pro", estado: "RJ", cores: ["verde"] });
    const f = Object.fromEntries((await readFields(out)).map((x) => [x.name, x.value]));
    expect(f).toEqual({ nome: "Maria Silva", aceito: true, plano: "pro", estado: "RJ", cores: ["verde"] });
    const ann = await (await (await pdfjs.getDocument({ data: out.slice() }).promise).getPage(1)).getAnnotations();
    expect(ann.find((a: { fieldName?: string }) => a.fieldName === "nome")?.fieldValue).toBe("Maria Silva");
  });

  it("flatten burns the values into the page", async () => {
    const out = await applyEdits(await formPdf(), [], { nome: "Flat" }, { flatten: true });
    expect(await readFields(out)).toHaveLength(0);
    expect((await texts(out)).some((t) => t.str === "Flat")).toBe(true);
  });
});

describe("edit: model", () => {
  it("drag boxes normalise and remember the line direction", () => {
    expect(boxFromDrag({ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.1 })).toMatchObject({ x: 0.2, y: 0.1, flip: false });
    expect(boxFromDrag({ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.1 }).flip).toBe(true);
  });
  it("ink strokes become box-relative", () => {
    const b = inkBox([[[0.2, 0.2], [0.4, 0.6]]], 0);
    expect(b).toMatchObject({ x: 0.2, y: 0.2 });
    expect(b.w).toBeCloseTo(0.2); expect(b.h).toBeCloseTo(0.4);
    expect(b.strokes[0][1][0]).toBeCloseTo(1); expect(b.strokes[0][1][1]).toBeCloseTo(1);
  });
  it("resizing text scales its font", () => {
    const r = resizeBox(text(), 2, 0, 0.03);
    expect(r.size).toBeCloseTo(40); expect(r.w).toBeCloseTo(0.6);
  });
  it("undo / redo", () => {
    let h = history<number[]>([]);
    h = commit(h, [1]); h = commit(h, [1, 2]); h = amend(h, [1, 3]);
    expect(undo(h).present).toEqual([1]);
    expect(redo(undo(h)).present).toEqual([1, 3]);
    expect(commit(undo(h), [9]).future).toEqual([]);
  });
  it("names the output", () => expect(editedName("contrato.pdf")).toBe("contrato-editado.pdf"));
});
