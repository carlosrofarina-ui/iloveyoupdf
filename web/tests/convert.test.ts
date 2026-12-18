import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { inflateSync } from "zlib";
import { PDFDocument } from "pdf-lib";
import { parsePages } from "@/lib/convert/pages";
import { encodePng } from "@/lib/convert/png";
import { imagesToPdf } from "@/lib/convert/pdf";
import { decodeTiff } from "@/lib/convert/tiff";
import { decodeHeic } from "@/lib/convert/heic";
import { pageSvg } from "@/lib/convert/svg";
import { CONVERT, outName, kindOf } from "@/lib/convert/spec";
import { TOOLS } from "@/lib/tools";

const fx = (n: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "../../tests/fixtures", n)));
const pixel = (rgba: Uint8Array, w: number, x: number, y: number) => Array.from(rgba.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

describe("page selection", () => {
  it("empty or 'all' means every page", () => {
    expect(parsePages("", 3)).toEqual([1, 2, 3]);
    expect(parsePages(" all ", 2)).toEqual([1, 2]);
  });
  it("reads lists, ranges and open ranges, without repeats", () => {
    expect(parsePages("1-3, 5", 6)).toEqual([1, 2, 3, 5]);
    expect(parsePages("4-", 6)).toEqual([4, 5, 6]);
    expect(parsePages("2,2,1", 3)).toEqual([2, 1]);
    expect(parsePages("3-1", 3)).toEqual([3, 2, 1]);
  });
  it("rejects pages out of range and garbage", () => {
    expect(parsePages("0", 3)).toBeNull();
    expect(parsePages("4", 3)).toBeNull();
    expect(parsePages("a-b", 3)).toBeNull();
    expect(parsePages("1,,2", 3)).toEqual([1, 2]);
  });
});

describe("PNG encoder", () => {
  it("writes a valid PNG whose pixels decode back", async () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 10, 20, 30, 0]);
    const png = await encodePng(rgba, 2, 2);
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(png.buffer, png.byteOffset);
    expect(view.getUint32(16)).toBe(2);
    expect(view.getUint32(20)).toBe(2);
    // IDAT: zlib stream of filter byte 0 + raw rows
    const idat = png.indexOf(0x49, 33); // 'I' of IDAT
    const len = view.getUint32(idat - 4);
    const raw = inflateSync(png.slice(idat + 4, idat + 4 + len));
    expect(Array.from(raw)).toEqual([0, ...rgba.slice(0, 8), 0, ...rgba.slice(8)]);
    // and pdf-lib accepts it
    const doc = await PDFDocument.create();
    await expect(doc.embedPng(png)).resolves.toBeTruthy();
  });
});

describe("images → PDF", () => {
  it("one page per image, page sized to the image", async () => {
    const png = await encodePng(new Uint8Array(4 * 300 * 200).fill(200), 300, 200);
    const pdf = await imagesToPdf([{ data: png, type: "png", width: 300, height: 200 }, { data: fx("sample.jpg"), type: "jpg", width: 640, height: 480 }]);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 200 });
    expect(doc.getPage(1).getSize()).toEqual({ width: 640, height: 480 });
  });
  it("caps giant images to the PDF page limit, keeping the ratio", async () => {
    const png = await encodePng(new Uint8Array(4 * 2 * 1), 2, 1);
    const pdf = await imagesToPdf([{ data: png, type: "png", width: 40000, height: 20000 }]);
    const { width, height } = (await PDFDocument.load(pdf)).getPage(0).getSize();
    expect(width).toBe(14400);
    expect(height).toBe(7200);
  });
});

describe("TIFF", () => {
  it("decodes every page of a multipage LZW TIFF", () => {
    const pages = decodeTiff(fx("sample.tiff"));
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ width: 300, height: 200 });
    expect(pixel(pages[0].rgba, 300, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(pixel(pages[1].rgba, 300, 5, 5)).toEqual([0, 0, 255, 255]);
  });
  it("decodes CCITT G4 (fax) pages", () => {
    const pages = decodeTiff(fx("sample-g4.tiff"));
    expect(pages).toHaveLength(2);
    expect(pages[0].rgba.length).toBe(300 * 200 * 4);
  });
  it("throws on non-TIFF bytes", () => {
    expect(() => decodeTiff(fx("sample.png"))).toThrow();
  });
});

describe("HEIC (libheif WASM)", () => {
  it("decodes every image of a HEIC file", async () => {
    const imgs = await decodeHeic(fx("sample.heic"));
    expect(imgs).toHaveLength(2);
    expect(imgs[0]).toMatchObject({ width: 300, height: 200 });
    const [r, g, b] = pixel(imgs[0].rgba, 300, 5, 5);
    expect(r).toBeGreaterThan(200);
    expect(g + b).toBeLessThan(60);
    const [r2, , b2] = pixel(imgs[1].rgba, 300, 5, 5);
    expect(b2).toBeGreaterThan(200);
    expect(r2).toBeLessThan(40);
  }, 30000);
  it("rejects bytes that aren't HEIF", async () => {
    await expect(decodeHeic(fx("sample.png"))).rejects.toThrow();
  });
});

describe("PDF page → SVG", () => {
  it("embeds the page image and real, escaped text at the right place", () => {
    const svg = pageSvg({
      width: 200, height: 100, image: "data:image/png;base64,AAAA",
      texts: [{ str: "R&D <ok> \"x\"", transform: [12, 0, 0, 12, 10, 20], width: 50, fontName: "g_d0_f1" }],
    });
    expect(svg.startsWith("<?xml")).toBe(true);
    expect(svg).toContain('viewBox="0 0 200 100"');
    expect(svg).toContain('<image href="data:image/png;base64,AAAA" x="0" y="0" width="200" height="100"');
    expect(svg).toContain("R&amp;D &lt;ok&gt; &quot;x&quot;");
    // PDF y goes up; SVG y goes down: baseline at 100 - 20
    expect(svg).toContain('transform="matrix(12 0 0 12 10 80)"');
    expect(svg).toContain('textLength="4.1667"');
    expect(svg).not.toContain("g_d0_f1");
  });
  it("skips empty text items", () => {
    const svg = pageSvg({ width: 10, height: 10, image: "data:,", texts: [{ str: "  ", transform: [1, 0, 0, 1, 0, 0], width: 0 }] });
    expect(svg).not.toContain("<text");
  });
});

describe("conversion specs", () => {
  it("every convert tool in the catalog has a spec and vice versa", () => {
    const ids = TOOLS.filter((t) => t.runner === "convert").map((t) => t.id).sort();
    expect(ids).toEqual(Object.keys(CONVERT).sort());
    expect(ids).toEqual(["heic-to-jpg", "heic-to-pdf", "pdf-to-png", "pdf-to-svg", "tiff-to-pdf", "webp-to-pdf", "webp-to-png"]);
  });
  it("names outputs after the input", () => {
    expect(outName("Foto.HEIC", "jpg")).toBe("Foto.jpg");
    expect(outName("doc.pdf", "png", 3)).toBe("doc-3.png");
    expect(outName("noext", "pdf")).toBe("noext.pdf");
  });
  it("tells file kinds by extension or type", () => {
    expect(kindOf("a.HEIF", "")).toBe("heic");
    expect(kindOf("x", "image/heic")).toBe("heic");
    expect(kindOf("a.tif", "")).toBe("tiff");
    expect(kindOf("a.webp", "image/webp")).toBe("webp");
    expect(kindOf("a.pdf", "")).toBe("pdf");
    expect(kindOf("a.txt", "text/plain")).toBeNull();
  });
});
