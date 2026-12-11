import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";
import { toGray, type Rgba } from "@/lib/scan/geometry";
import {
  ID1, MODE, MODES, findGutter, flattenCurve, finish, idLayout, isSkin, normalizeIllumination, paperEdges, removeFingers, splitSpread, whiteboard,
} from "@/lib/scan/modes";
import { buildIdPdf } from "@/lib/scan/pdf";

const img = (w: number, h: number, f: (x: number, y: number) => [number, number, number]): Rgba => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }
  return { data: d, width: w, height: h };
};
const px = (m: Rgba, x: number, y: number) => { const i = (y * m.width + x) * 4; return [m.data[i], m.data[i + 1], m.data[i + 2]]; };
const SKIN: [number, number, number] = [224, 172, 140];

describe("scanner modes", () => {
  it("every mode has a preset; receipts are high-contrast strips, ID pairs pages", () => {
    expect(MODES).toEqual(["document", "book", "id", "receipt", "whiteboard"]);
    expect(MODE.receipt).toMatchObject({ filter: "bw", size: "fit" });
    expect(MODE.book).toMatchObject({ split: true, flatten: true });
    expect(MODE.id.pair).toBe(true);
    expect(MODE.whiteboard.filter).toBe("whiteboard");
  });

  it("book: finds the gutter and splits the spread there", () => {
    const spread = img(200, 100, (x) => (Math.abs(x - 108) < 3 ? [60, 60, 60] : [235, 235, 230]));
    expect(Math.abs(findGutter(toGray(spread)) - 108)).toBeLessThanOrEqual(2);
    const [l, r] = splitSpread(spread);
    expect(l.width + r.width).toBe(200);
    expect(l.height).toBe(100);
    expect(Math.abs(l.width - 108)).toBeLessThanOrEqual(2);
  });

  it("book: flattens a curved page so its top and bottom edges become straight", () => {
    // paper whose top edge sags in the middle (parabola), dark background above it
    const W = 160, H = 120, sag = (x: number) => Math.round(4 + 20 * (1 - ((x - W / 2) / (W / 2)) ** 2));
    const curved = img(W, H, (x, y) => (y < sag(x) || y > H - 6 ? [20, 20, 20] : [240, 240, 240]));
    const before = paperEdges(toGray(curved)).top;
    expect(Math.max(...before) - Math.min(...before)).toBeGreaterThan(12);
    const flat = flattenCurve(curved);
    const after = paperEdges(toGray(flat)).top;
    expect(Math.max(...after)).toBeLessThanOrEqual(2);
    expect(px(flat, W / 2, H / 2)[0]).toBeGreaterThan(200);
  });

  it("shadows: lighting correction turns a shaded page white and keeps the ink dark", () => {
    const shaded = img(200, 200, (x, y) => (x > 90 && x < 110 && y > 90 && y < 110 ? [30, 30, 30] : [120 + (x * 130) / 200, 120 + (x * 130) / 200, 115 + (x * 130) / 200]));
    const out = normalizeIllumination(shaded);
    for (const x of [5, 50, 150, 195]) expect(px(out, x, 20)[1], `x=${x}`).toBeGreaterThan(225);
    expect(px(out, 100, 100)[1]).toBeLessThan(90);
  });

  it("fingers: skin touching the border is painted with the paper colour; skin in the middle stays", () => {
    expect(isSkin(...SKIN)).toBe(true);
    expect(isSkin(250, 250, 250)).toBe(false);
    expect(isSkin(30, 30, 30)).toBe(false);
    const page = img(200, 200, (x, y) => (x < 18 && y > 80 && y < 120 ? SKIN : x > 95 && x < 105 && y > 95 && y < 105 ? SKIN : [246, 246, 244]));
    const out = removeFingers(page);
    expect(px(out, 5, 100)[1]).toBeGreaterThan(235);
    expect(px(out, 17, 100)[1]).toBeGreaterThan(235);
    expect(px(out, 100, 100)).toEqual([...SKIN]);
  });

  it("whiteboard: white background, markers stay coloured", () => {
    const board = img(120, 120, (x, y) => (y > 55 && y < 65 ? [30, 80, 200] : [200 - x / 3, 205 - x / 3, 200 - x / 3]));
    const out = whiteboard(board);
    expect(px(out, 10, 10)).toEqual([255, 255, 255]);
    expect(px(out, 110, 110)).toEqual([255, 255, 255]);
    const [r, , b] = px(out, 60, 60);
    expect(b - r).toBeGreaterThan(120);
  });

  it("finish runs the clean-up before the filter", () => {
    const page = img(60, 60, (x) => (x < 6 ? SKIN : [240, 240, 240]));
    const bw = finish(page, "bw", { deshadow: true });
    expect(px(bw, 2, 30)).toEqual([255, 255, 255]);
  });

  it("ID: both sides fit on A4 at real ID-1 size without overlapping", () => {
    const l = idLayout(595.28, 841.89);
    expect(l.front.width).toBeCloseTo(ID1.width, 3);
    expect(l.front.height).toBeCloseTo(ID1.height, 3);
    expect(l.front.y).toBeGreaterThan(l.back.y + l.back.height);
    expect(l.front.y + l.front.height).toBeLessThan(841.89);
    expect(l.back.y).toBeGreaterThan(0);
    expect(l.front.x + l.front.width / 2).toBeCloseTo(595.28 / 2, 3);
  });

  it("ID: front + back pairs become one A4 page each", async () => {
    const symbol = new Uint8Array(fs.readFileSync(path.join(__dirname, "../public/brand-symbol.png")));
    const jpeg = new Uint8Array(fs.readFileSync(path.join(__dirname, "../e2e/fixtures/doc-angle-1.jpg")));
    const side = { jpeg, width: 856, height: 540 };
    const pdf = await buildIdPdf([[side, side], [side, undefined]], symbol);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize().width).toBeCloseTo(595.28, 1);
  });
});
