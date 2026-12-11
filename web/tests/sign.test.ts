import { describe, it, expect } from "vitest";
import { PDFDocument, PDFArray, PDFName, PDFRawStream, decodePDFRawStream, PDFDict } from "pdf-lib";
import {
  viewSize, viewToPdf, placementMatrix, screenToFraction, fractionToScreen, resizeFromCorner, parsePages, signedName, normRotation,
  type PageGeom, type Rotation,
} from "@/lib/sign/geometry";
import { stampPdf, imageToPdf, blankPdf, pageGeom } from "@/lib/sign/pdf";

const A4 = { width: 595.28, height: 841.89 };
const LETTER = { width: 612, height: 792 };
const geom = (size: { width: number; height: number }, rotate: Rotation, x0 = 0, y0 = 0): PageGeom => ({ ...size, x0, y0, rotate });

// 1×1 red PNG
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64"));

/** Every `a b c d e f cm` followed by `Do` in the page's content streams. */
async function imageMatrices(bytes: Uint8Array, pageIndex: number): Promise<number[][]> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(pageIndex);
  const c = page.node.get(PDFName.of("Contents"));
  const refs = c instanceof PDFArray ? c.asArray() : [c];
  const text = refs.map((r) => {
    const s = doc.context.lookup(r!);
    return s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : "";
  }).join("\n");
  return [...text.matchAll(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s*\/Sig-?\w* Do/g)].map((m) => m.slice(1, 7).map(Number));
}

describe("view ↔ PDF coordinates", () => {
  it.each([["A4", A4], ["Letter", LETTER]] as const)("%s: displayed size swaps for 90/270", (_n, size) => {
    expect(viewSize(geom(size, 0))).toEqual(size);
    expect(viewSize(geom(size, 90))).toEqual({ width: size.height, height: size.width });
    expect(viewSize(geom(size, 180))).toEqual(size);
    expect(viewSize(geom(size, 270))).toEqual({ width: size.height, height: size.width });
  });

  // The displayed top-left corner of the page lands on a different PDF corner per rotation.
  it.each([
    [0, { x: 0, y: 792 }], [90, { x: 0, y: 0 }], [180, { x: 612, y: 0 }], [270, { x: 612, y: 792 }],
  ] as const)("Letter rotated %i: displayed top-left → %o", (rot, pt) => {
    expect(viewToPdf(geom(LETTER, rot), 0, 0)).toEqual(pt);
  });

  it.each([0, 90, 180, 270] as const)("rotation %i maps the displayed bottom-right to the opposite PDF corner and honours the MediaBox origin", (rot) => {
    const g = geom(A4, rot, 10, 20);
    const s = viewSize(g);
    const tl = viewToPdf(g, 0, 0), br = viewToPdf(g, s.width, s.height);
    expect(Math.abs(tl.x - br.x)).toBeCloseTo(A4.width);
    expect(Math.abs(tl.y - br.y)).toBeCloseTo(A4.height);
    for (const p of [tl, br]) {
      expect([10, 10 + A4.width].some((x) => Math.abs(x - p.x) < 1e-6)).toBe(true);
      expect([20, 20 + A4.height].some((y) => Math.abs(y - p.y) < 1e-6)).toBe(true);
    }
  });

  it.each([0.5, 1, 1.75, 3])("zoom %f: screen pixels → fractions are zoom independent", (zoom) => {
    const g = geom(A4, 90);
    const s = viewSize(g);
    const px = fractionToScreen(g, zoom, 0.25, 0.6);
    expect(px.x).toBeCloseTo(0.25 * s.width * zoom);
    const f = screenToFraction(g, zoom, px.x, px.y);
    expect(f.x).toBeCloseTo(0.25);
    expect(f.y).toBeCloseTo(0.6);
  });
});

describe("placement matrix", () => {
  it("unrotated A4: box at (10%,20%) 30%×5% → exact cm", () => {
    const m = placementMatrix(geom(A4, 0), { x: 0.1, y: 0.2, w: 0.3, h: 0.05, angle: 0 });
    const W = A4.width, H = A4.height;
    expect(m[0]).toBeCloseTo(0.3 * W, 3);
    expect(m[1]).toBeCloseTo(0, 3);
    expect(m[2]).toBeCloseTo(0, 3);
    expect(m[3]).toBeCloseTo(0.05 * H, 3);
    expect(m[4]).toBeCloseTo(0.1 * W, 3);
    expect(m[5]).toBeCloseTo(H - 0.25 * H, 3);
  });

  it("page rotated 90: image is counter-rotated so it reads upright on screen", () => {
    // displayed Letter landscape 792×612; box 100×50pt at displayed (0,0)
    const g = geom(LETTER, 90);
    const m = placementMatrix(g, { x: 0, y: 0, w: 100 / 792, h: 50 / 612, angle: 0 });
    // image x-axis follows displayed "right" = PDF +y; image y-axis follows displayed "up" = PDF -x
    expect(m.map((n) => Math.round(n * 100) / 100)).toEqual([0, 100, -50, 0, 50, 0]);
  });

  it.each([180, 270] as const)("page rotated %i keeps the box size", (rot) => {
    const g = geom(A4, rot), s = viewSize(g);
    const m = placementMatrix(g, { x: 0.2, y: 0.3, w: 0.25, h: 0.1, angle: 0 });
    expect(Math.hypot(m[0], m[1])).toBeCloseTo(0.25 * s.width, 3);
    expect(Math.hypot(m[2], m[3])).toBeCloseTo(0.1 * s.height, 3);
  });

  it("user rotation 90° turns the image around its centre", () => {
    const g = geom(A4, 0);
    const o = { x: 0.4, y: 0.4, w: 0.2, h: 0.1, angle: 90 };
    const m = placementMatrix(g, o);
    const centre = { x: m[4] + (m[0] + m[2]) / 2, y: m[5] + (m[1] + m[3]) / 2 };
    expect(centre.x).toBeCloseTo(0.5 * A4.width, 3);
    expect(centre.y).toBeCloseTo(A4.height - 0.45 * A4.height, 3);
    expect(m[0]).toBeCloseTo(0, 3); // image width now runs down the page
    expect(m[1]).toBeCloseTo(-0.2 * A4.width, 3);
  });
});

describe("resize, pages, names", () => {
  it("resizing keeps the aspect ratio and the opposite corner fixed", () => {
    const o = { x: 0.2, y: 0.2, w: 0.2, h: 0.1, angle: 0 };
    const r = resizeFromCorner(o, 2, 0.1, 0.05, 1);
    expect(r.w / r.h).toBeCloseTo(2);
    expect(r.w).toBeCloseTo(0.3);
    expect([r.x, r.y]).toEqual([0.2, 0.2]);
    const l = resizeFromCorner(o, 0, 0.1, 0.05, 1);
    expect(l.x + l.w).toBeCloseTo(0.4);
    expect(l.y + l.h).toBeCloseTo(0.3);
  });

  it("parses page lists", () => {
    expect(parsePages("1, 3-5, 9, 2-1", 6)).toEqual([0, 1, 2, 3, 4]);
    expect(parsePages("x", 3)).toEqual([]);
  });

  it("names the output", () => {
    expect(signedName("Contrato.final.pdf")).toBe("Contrato.final-assinado.pdf");
    expect(signedName("foto.JPG")).toBe("foto-assinado.pdf");
  });

  it("normalises rotations", () => {
    expect(normRotation(-90)).toBe(270);
    expect(normRotation(450)).toBe(90);
  });
});

describe("generated PDF", () => {
  it.each([0, 90, 180, 270] as const)("A4 rotated %i: stamp lands with the chosen matrix", async (rot) => {
    const src = await blankPdf([{ ...A4, rotate: rot }, { ...LETTER }]);
    const place = { x: 0.6, y: 0.75, w: 0.3, h: 0.08, angle: 0 };
    const out = await stampPdf(src, [{ page: 0, ...place, bytes: PNG, mime: "image/png" }]);
    const doc = await PDFDocument.load(out);
    expect(pageGeom(doc.getPage(0)).rotate).toBe(rot);
    const found = await imageMatrices(out, 0);
    expect(found).toHaveLength(1);
    const want = placementMatrix(geom(A4, rot), place);
    found[0].forEach((n, i) => expect(n).toBeCloseTo(want[i], 3));
    expect(await imageMatrices(out, 1)).toHaveLength(0);
  });

  it("offset MediaBox is honoured and one image is shared by several pages", async () => {
    const src = await blankPdf([{ ...LETTER, x0: 50, y0: 100 }, { ...LETTER, x0: 50, y0: 100 }]);
    const place = { x: 0, y: 0, w: 0.5, h: 0.1, angle: 0 };
    const out = await stampPdf(src, [0, 1].map((page) => ({ page, ...place, bytes: PNG, mime: "image/png" as const })));
    const m = (await imageMatrices(out, 1))[0];
    expect(m[4]).toBeCloseTo(50);
    expect(m[5]).toBeCloseTo(100 + 792 - 79.2);
    const doc = await PDFDocument.load(out);
    const xo = (p: number) => (doc.getPage(p).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict)).values()[0];
    expect(xo(0)).toBe(xo(1));
  });

  it("an image becomes a one-page PDF", async () => {
    const pdf = await imageToPdf(PNG, "image/png");
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 0.75, height: 0.75 });
  });
});
