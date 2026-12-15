import { describe, it, expect } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument } from "pdf-lib";
import { blankPdf } from "@/lib/sign/pdf";
import { formPdf } from "@/lib/edit/pdf";
import { createFields, fillForm, pdfRectToView, readForm, viewToPdfRect } from "@/lib/forms/pdf";
import { formsName, missingRequired, moveField, newField, resizeField, uniqueName, type NewField } from "@/lib/forms/model";

async function texts(bytes: Uint8Array) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const c = await (await doc.getPage(1)).getTextContent();
  return (c.items as { str: string }[]).map((i) => i.str).filter((s) => s.trim());
}

describe("forms: geometry", () => {
  it.each([0, 90, 180, 270])("view box ↔ PDF rect round-trips on a %i° page", (rotate) => {
    const g = { x0: 10, y0: 20, width: 600, height: 800, rotate: rotate as 0 | 90 | 180 | 270 };
    const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };
    const r = viewToPdfRect(g, box);
    const back = pdfRectToView(g, r);
    for (const k of ["x", "y", "w", "h"] as const) expect(back[k]).toBeCloseTo(box[k], 6);
  });

  it("unrotated: top of the view is the top of the page", () => {
    const g = { x0: 0, y0: 0, width: 600, height: 800, rotate: 0 as const };
    expect(viewToPdfRect(g, { x: 0.5, y: 0, w: 0.5, h: 0.1 })).toEqual({ x: 300, y: 720, width: 300, height: 80 });
  });
});

describe("forms: read", () => {
  it("lists fields with type, required flag and where each widget sits", async () => {
    const f = await readForm(await formPdf());
    expect(f.map((x) => [x.name, x.type])).toEqual([["nome", "text"], ["aceito", "checkbox"], ["plano", "radio"], ["estado", "dropdown"], ["cores", "list"]]);
    const nome = f[0];
    expect(nome.required).toBe(false);
    expect(nome.widgets).toHaveLength(1);
    expect(nome.widgets[0].page).toBe(0);
    expect(nome.widgets[0].x).toBeCloseTo(160 / 595.28, 2);
    expect(nome.widgets[0].y).toBeCloseTo((841.89 - 779) / 841.89, 2);
    const plano = f[2];
    expect(plano.widgets.map((w) => w.option)).toEqual(["basico", "pro"]);
  });

  it("a PDF without a form has no fields", async () => {
    expect(await readForm(await blankPdf([{ width: 300, height: 300 }]))).toEqual([]);
  });
});

describe("forms: create", () => {
  const make = (o: Partial<NewField>): NewField => ({ ...newField(o.kind ?? "text", 0, { x: 0.1, y: 0.1, w: 0.4, h: 0.04 }, 1), ...o });

  it("writes a valid AcroForm with every kind, names, required flags and defaults", async () => {
    const fields: NewField[] = [
      make({ id: 1, kind: "text", name: "nome", required: true, value: "Ana" }),
      make({ id: 2, kind: "checkbox", name: "aceito", value: "true", y: 0.2, w: 0.04, h: 0.03 }),
      make({ id: 3, kind: "radio", name: "plano", option: "basico", y: 0.3, w: 0.04, h: 0.03 }),
      make({ id: 4, kind: "radio", name: "plano", option: "pro", x: 0.3, y: 0.3, w: 0.04, h: 0.03, value: "pro" }),
      make({ id: 5, kind: "dropdown", name: "estado", options: ["SP", "RJ"], value: "RJ", y: 0.4 }),
      make({ id: 6, kind: "date", name: "nascimento", y: 0.5 }),
      make({ id: 7, kind: "signature", name: "assinatura", y: 0.6, h: 0.08 }),
    ];
    const out = await createFields(await blankPdf([{ width: 595, height: 842 }]), fields);
    const f = await readForm(out);
    expect(f.map((x) => [x.name, x.type, x.required])).toEqual([
      ["nome", "text", true], ["aceito", "checkbox", false], ["plano", "radio", false], ["estado", "dropdown", false],
      ["nascimento", "date", false], ["assinatura", "signature", false],
    ]);
    expect(Object.fromEntries(f.map((x) => [x.name, x.value]))).toMatchObject({ nome: "Ana", aceito: true, plano: "pro", estado: "RJ", nascimento: "" });
    expect(f.find((x) => x.name === "plano")!.options).toEqual(["basico", "pro"]);
    // the widget lands where it was drawn
    expect(f[0].widgets[0].x).toBeCloseTo(0.1, 3);
    expect(f[0].widgets[0].w).toBeCloseTo(0.4, 3);
    // pdf.js (a real viewer) sees the fields too
    const ann = await (await (await pdfjs.getDocument({ data: out.slice() }).promise).getPage(1)).getAnnotations();
    expect(ann.map((a: { fieldName?: string }) => a.fieldName).filter(Boolean)).toEqual(expect.arrayContaining(["nome", "aceito", "plano", "estado", "nascimento", "assinatura"]));
  });

  it("keeps the fields the PDF already had", async () => {
    const out = await createFields(await formPdf(), [make({ id: 1, name: "extra" })]);
    expect((await readForm(out)).map((x) => x.name)).toContain("nome");
    expect((await readForm(out)).map((x) => x.name)).toContain("extra");
  });

  it("works on rotated pages", async () => {
    const out = await createFields(await blankPdf([{ width: 600, height: 800, rotate: 90 }]), [make({ id: 1, name: "r", x: 0.25, y: 0.5, w: 0.2, h: 0.05 })]);
    const [w] = (await readForm(out))[0].widgets;
    expect(w.x).toBeCloseTo(0.25, 3);
    expect(w.y).toBeCloseTo(0.5, 3);
  });
});

describe("forms: fill", () => {
  it("fills every kind and the values survive save", async () => {
    const src = await createFields(await formPdf(), [make2("data", "date")]);
    const out = await fillForm(src, { nome: "Maria", aceito: true, plano: "pro", estado: "RJ", cores: ["verde"], data: "15/12/2026" });
    const v = Object.fromEntries((await readForm(out)).map((x) => [x.name, x.value]));
    expect(v).toEqual({ nome: "Maria", aceito: true, plano: "pro", estado: "RJ", cores: ["verde"], data: "15/12/2026" });
  });

  it("flatten makes the form non-editable and keeps the text on the page", async () => {
    const out = await fillForm(await formPdf(), { nome: "Plana" }, { flatten: true });
    expect(await readForm(out)).toEqual([]);
    expect(await texts(out)).toContain("Plana");
    // and the AcroForm has no fields left
    const doc = await PDFDocument.load(out);
    expect(doc.getForm().getFields()).toHaveLength(0);
  });

  it("flatten also works on forms with signature fields", async () => {
    const src = await createFields(await blankPdf([{ width: 595, height: 842 }]), [make2("t", "text"), make2("sig", "signature")]);
    const out = await fillForm(src, { t: "ok" }, { flatten: true });
    expect(await readForm(out)).toEqual([]);
  });
});

function make2(name: string, kind: NewField["kind"]): NewField {
  return { ...newField(kind, 0, { x: 0.5, y: 0.8, w: 0.3, h: 0.04 }, 9), name };
}

describe("forms: model", () => {
  it("lists the required fields left empty", () => {
    const fields = [
      { name: "a", type: "text", required: true, value: "" },
      { name: "b", type: "checkbox", required: true, value: false },
      { name: "c", type: "text", required: false, value: "" },
      { name: "d", type: "list", required: true, value: [] as string[] },
      { name: "e", type: "text", required: true, value: "x" },
      { name: "s", type: "signature", required: true, value: "" },
    ] as Parameters<typeof missingRequired>[0];
    expect(missingRequired(fields, {})).toEqual(["a", "b", "d"]);
    expect(missingRequired(fields, { a: "ok", b: true, d: ["x"] })).toEqual([]);
    expect(missingRequired(fields, { e: "   " })).toEqual(["a", "b", "d", "e"]);
  });

  it("new field names are unique", () => {
    expect(uniqueName("texto", ["texto", "texto_2"])).toBe("texto_3");
    expect(uniqueName("data", [])).toBe("data");
  });

  it("new fields get a unique name per kind; radio options are numbered", () => {
    const f = newField("text", 0, { x: 0, y: 0, w: 0.1, h: 0.1 }, 1, ["text"]);
    expect(f.name).toBe("text_2");
    expect(f.required).toBe(false);
    const r = newField("radio", 0, { x: 0, y: 0, w: 0.1, h: 0.1 }, 2);
    expect(r.option).toBe("1");
    expect(newField("dropdown", 0, { x: 0, y: 0, w: 0.1, h: 0.1 }, 3).options.length).toBeGreaterThan(0);
  });

  it("output file name", () => {
    expect(formsName("contrato.pdf", "fill")).toBe("contrato-preenchido.pdf");
    expect(formsName("contrato.pdf", "create")).toBe("contrato-formulario.pdf");
  });
});

describe("forms: drag", () => {
  it("moving and resizing keep the field on the page", () => {
    const b = { x: 0.8, y: 0.9, w: 0.1, h: 0.05 };
    const m = moveField(b, 0.5, 0.5);
    expect(m.x).toBeCloseTo(0.9); expect(m.y).toBeCloseTo(0.95);
    expect(moveField(b, -2, -2)).toMatchObject({ x: 0, y: 0 });
    const r = resizeField(b, 1, 1);
    expect(r.w).toBeCloseTo(0.2); expect(r.h).toBeCloseTo(0.1);
    expect(resizeField(b, -1, -1)).toMatchObject({ w: 0.015, h: 0.012 });
  });
});
