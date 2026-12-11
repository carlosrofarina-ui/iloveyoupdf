import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { PDFDocument, PDFRawStream, PDFArray, PDFName, decodePDFRawStream, StandardFonts } from "pdf-lib";
import { WATERMARK_TEXT, WM, buildPdf, pageSizeFor, watermarkLayout } from "@/lib/scan/pdf";
import { applyFilter, boundingRect, detectQuad, homography, applyH, moveCorner, quadSize, toGray, warp, type Quad, type Rgba } from "@/lib/scan/geometry";
import { zip, crc32 } from "@/lib/scan/zip";
import { outputNames } from "@/lib/scan/names";

const symbol = new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/brand-symbol.png")));
const jpeg = new Uint8Array(fs.readFileSync(path.join(__dirname, "../e2e/fixtures/doc-angle-1.jpg")));

describe("watermark layout", () => {
  const measure = (s: number) => s * 6; // fake text width
  it.each([[595.28, 841.89], [612, 792], [841.89, 595.28], [300, 900]])("sits bottom-right inside the margin on %sx%s", (w, h) => {
    const l = watermarkLayout(w, h, measure, 256 / 224);
    const margin = Math.max(WM.minMargin, Math.min(w, h) * WM.marginRatio);
    expect(l.height).toBeCloseTo(h * 0.03, 5);
    expect(l.x + l.width).toBeCloseTo(w - margin, 5);
    expect(l.y).toBeCloseTo(margin, 5);
    expect(l.x).toBeGreaterThan(w / 2); // right half
    expect(l.symbol.x).toBe(l.x);
    expect(l.text.x).toBeGreaterThan(l.symbol.x + l.symbol.width);
    expect(l.text.x + l.text.width).toBeCloseTo(w - margin, 5);
    expect(l.text.y).toBeGreaterThanOrEqual(l.y);
    expect(l.text.size).toBeLessThan(l.height);
  });
  it("uses ~60% opacity", () => expect(WM.opacity).toBe(0.6));
});

async function pageTexts(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => {
    const c = p.node.get(PDFName.of("Contents"));
    const refs = c instanceof PDFArray ? c.asArray() : [c];
    return refs.map((r) => {
      const s = doc.context.lookup(r!) as PDFRawStream;
      return Buffer.from(decodePDFRawStream(s).decode()).toString("latin1");
    }).join("\n");
  });
}

describe("buildPdf", () => {
  it.each(["a4", "letter", "fit"] as const)("puts %s pages with the watermark text on every page", async (size) => {
    const bytes = await buildPdf([{ jpeg, width: 1200, height: 1600 }, { jpeg, width: 1200, height: 1600 }, { jpeg, width: 1200, height: 1600 }], size, symbol);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    const hex = Buffer.from(WATERMARK_TEXT, "latin1").toString("hex").toUpperCase();
    const texts = await pageTexts(bytes);
    for (const t of texts) {
      expect(t.toUpperCase()).toContain(hex);
      expect(t).toMatch(/Do/); // symbol image drawn
    }
    const [w, h] = pageSizeFor(size, 1200, 1600);
    expect(doc.getPage(0).getSize().width).toBeCloseTo(w, 1);
    expect(doc.getPage(0).getSize().height).toBeCloseTo(h, 1);
  });

  it("draws the text at the computed position and size", async () => {
    const bytes = await buildPdf([{ jpeg, width: 1200, height: 1600 }], "a4", symbol);
    const [t] = await pageTexts(bytes);
    const tmp = await PDFDocument.create();
    const font = await tmp.embedFont(StandardFonts.Helvetica);
    const l = watermarkLayout(595.28, 841.89, (s) => font.widthOfTextAtSize(WATERMARK_TEXT, s), 256 / 224);
    const tf = t.match(/\/Helvetica\S* ([\d.]+) Tf/)!;
    const tm = t.match(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/)!;
    expect(+tf[1]).toBeCloseTo(l.text.size, 3);
    expect(+tm[1]).toBeCloseTo(l.text.x, 3);
    expect(+tm[2]).toBeCloseTo(l.text.y, 3);
    // symbol: placed with a cm at (x, y), then scaled to (w, h)
    const sym = t.match(/gs\s+1 0 0 1 ([\d.]+) ([\d.]+) cm\s+1 0 0 1 0 0 cm\s+([\d.]+) 0 0 ([\d.]+) 0 0 cm\s+1 0 0 1 0 0 cm\s+\/Image\S+ Do/)!;
    expect(+sym[1]).toBeCloseTo(l.symbol.x, 3);
    expect(+sym[2]).toBeCloseTo(l.symbol.y, 3);
    expect(+sym[4]).toBeCloseTo(841.89 * 0.03, 3);
    expect(t).toMatch(/\/GS\S+ gs/); // opacity graphics state
  });

  it("orients A4 to the image", () => {
    expect(pageSizeFor("a4", 1600, 1200)).toEqual([841.89, 595.28]);
    const [w, h] = pageSizeFor("fit", 1000, 500);
    expect(w / h).toBeCloseTo(2);
  });
});

function synthetic(): { img: Rgba; quad: Quad } {
  const w = 200, h = 160;
  const quad: Quad = [{ x: 40, y: 30 }, { x: 160, y: 20 }, { x: 170, y: 140 }, { x: 30, y: 130 }];
  const data = new Uint8ClampedArray(w * h * 4);
  const H = homography(quad, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = applyH(H, { x: x + 0.5, y: y + 0.5 });
    const inside = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
    const v = inside ? 245 : 70;
    data.set([v, v - 10, v - 20, 255], (y * w + x) * 4);
  }
  return { img: { data, width: w, height: h }, quad };
}

describe("geometry", () => {
  it("detects the corners of a bright sheet on a dark table", () => {
    const { img, quad } = synthetic();
    const q = detectQuad(toGray(img))!;
    expect(q).not.toBeNull();
    q.forEach((p, i) => {
      expect(Math.abs(p.x - quad[i].x)).toBeLessThan(4);
      expect(Math.abs(p.y - quad[i].y)).toBeLessThan(4);
    });
  });

  it("returns null on a flat image", () => {
    expect(detectQuad({ data: new Uint8Array(100).fill(128), width: 10, height: 10 })).toBeNull();
  });

  it("homography maps the four corners exactly", () => {
    const { quad } = synthetic();
    const H = homography([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], quad);
    [[0, 0], [10, 0], [10, 10], [0, 10]].forEach(([x, y], i) => {
      const p = applyH(H, { x, y });
      expect(p.x).toBeCloseTo(quad[i].x, 6);
      expect(p.y).toBeCloseTo(quad[i].y, 6);
    });
  });

  it("warps the sheet into a fully bright rectangle", () => {
    const { img, quad } = synthetic();
    const { width, height } = quadSize(quad);
    const out = warp(img, quad, width, height);
    let dark = 0;
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] < 150) dark++;
    expect(dark / (width * height)).toBeLessThan(0.03);
  });

  it("black & white filter yields only 0/255", () => {
    const { img } = synthetic();
    applyFilter(img, "bw");
    for (let i = 0; i < img.data.length; i += 4) expect([0, 255]).toContain(img.data[i]);
  });

  it("rectangle mode keeps the crop axis-aligned", () => {
    const r = boundingRect(synthetic().quad);
    const m = moveCorner(r, 0, { x: 50, y: 40 }, true);
    expect(m[1].y).toBe(40);
    expect(m[3].x).toBe(50);
    expect(m[2]).toEqual(r[2]);
  });
});

describe("zip", () => {
  it("writes a valid store-only archive", () => {
    const data = new TextEncoder().encode("hello");
    const z = zip([{ name: "a.pdf", data }, { name: "b.pdf", data }]);
    const dv = new DataView(z.buffer);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    expect(dv.getUint32(z.length - 22, true)).toBe(0x06054b50);
    expect(dv.getUint16(z.length - 22 + 10, true)).toBe(2);
    expect(crc32(data)).toBe(0x3610a686);
  });
});

describe("output names", () => {
  const d = new Date(2026, 11, 11, 2, 35, 7);
  it("single PDF uses the local date-time stamp", () => {
    expect(outputNames(d, 3, false)).toEqual({ files: ["iloveyoupdf.org-2026-12-11_02-35-07.pdf"] });
    expect(outputNames(d, 1, true)).toEqual({ files: ["iloveyoupdf.org-2026-12-11_02-35-07.pdf"] });
  });
  it("batch numbers each PDF and names the ZIP", () => {
    expect(outputNames(d, 2, true)).toEqual({
      files: ["iloveyoupdf.org-2026-12-11_02-35-07-01.pdf", "iloveyoupdf.org-2026-12-11_02-35-07-02.pdf"],
      zip: "iloveyoupdf.org-2026-12-11_02-35-07.zip",
    });
  });
});
