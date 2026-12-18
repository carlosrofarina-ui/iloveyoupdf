import { describe, it, expect } from "vitest";
import { inkRatio, isBlank, SENSITIVITY } from "@/lib/clean/blank";
import { dHash, duplicateGroups, hamming, normText } from "@/lib/clean/dupes";
import { planBySize } from "@/lib/clean/size";
import { chapterRanges, fileNames, flattenOutline } from "@/lib/clean/bookmarks";

/** w×h white page; `paint(x,y)` returns a gray level for that pixel or undefined. */
function page(w: number, h: number, paint: (x: number, y: number) => number | undefined, bg = 255) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = paint(x, y) ?? bg;
    const o = (y * w + x) * 4;
    d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
  }
  return d;
}

describe("blank pages", () => {
  const W = 200, H = 260;
  it("a white page has no ink", () => {
    expect(inkRatio(page(W, H, () => undefined), W, H)).toBe(0);
  });
  it("scan noise: isolated specks, dark borders and a gray background stay blank at medium", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const noisy = page(W, H, (x, y) => {
      if (x < 4 || y < 5 || x >= W - 4) return 30; // scanner edge
      if (rnd() < 0.004) return 40; // dust
      return undefined;
    }, 232);
    const r = inkRatio(noisy, W, H);
    expect(isBlank(r, 0, "medium")).toBe(true);
  });
  it("one line of text is not blank, even at high sensitivity", () => {
    const line = page(W, H, (x, y) => (y >= 120 && y < 126 && x >= 30 && x < 170 && x % 4 !== 0 ? 20 : undefined));
    const r = inkRatio(line, W, H);
    expect(r).toBeGreaterThan(SENSITIVITY.high);
    expect(isBlank(r, 0, "high")).toBe(false);
  });
  it("a text layer always means content", () => {
    expect(isBlank(0, 12, "high")).toBe(false);
    expect(isBlank(0, 1, "medium")).toBe(true);
  });
  it("higher sensitivity removes more", () => {
    expect(isBlank(0.004, 0, "low")).toBe(false);
    expect(isBlank(0.004, 0, "high")).toBe(true);
  });
});

describe("duplicate pages", () => {
  it("normalizes whitespace and case", () => {
    expect(normText("  Olá\n  MUNDO\t ")).toBe("olá mundo");
  });
  it("hashes and distances", () => {
    const a = new Uint8Array(72).map((_, i) => (i % 9) * 20);
    const b = a.slice(); b[0] = 250;
    expect(hamming(dHash(a), dHash(a))).toBe(0);
    expect(hamming(dHash(a), dHash(b))).toBeLessThanOrEqual(2);
  });
  it("groups by text when there is text, by image otherwise", () => {
    const long = "Contrato de prestação de serviços cláusula primeira";
    const groups = duplicateGroups([
      { text: long, hash: 1n },
      { text: "outra página com bastante texto diferente", hash: 1n },
      { text: long.toUpperCase(), hash: 999n },
      { text: "", hash: 0b1111n },
      { text: "", hash: 0b1110n },
      { text: "", hash: 0xffff_ffffn },
    ]);
    expect(groups).toEqual([[0, 2], [3, 4]]);
  });
  it("empty text never matches text pages", () => {
    expect(duplicateGroups([{ text: "", hash: 5n }, { text: "x".repeat(30), hash: 5n }])).toEqual([]);
  });
});

describe("split by size", () => {
  it("packs pages greedily under the limit", () => {
    expect(planBySize([4, 4, 4, 4, 4], 10)).toEqual({ chunks: [[0, 1], [2, 3], [4]], oversized: [] });
  });
  it("a page alone over the limit gets its own part and a warning", () => {
    expect(planBySize([3, 15, 3, 3], 10)).toEqual({ chunks: [[0], [1], [2, 3]], oversized: [1] });
  });
});

describe("split by bookmarks", () => {
  const outline = [
    { title: "Capítulo 1", page: 2, items: [{ title: "1.1", page: 3, items: [] }, { title: "1.2", page: 5, items: [] }] },
    { title: "Capítulo 2", page: 7, items: [] },
    { title: "Capítulo 2", page: 7, items: [] },
    { title: "Anexo: A/B?", page: 9, items: [] },
  ];
  it("flattens with levels", () => {
    expect(flattenOutline(outline).map((m) => `${m.level}:${m.title}`)).toEqual(["1:Capítulo 1", "2:1.1", "2:1.2", "1:Capítulo 2", "1:Capítulo 2", "1:Anexo: A/B?"]);
  });
  it("level 1 ranges: front matter, no empty parts, last runs to the end", () => {
    const r = chapterRanges(flattenOutline(outline), 1, 12);
    expect(r.map((x) => [x.title, x.start, x.end])).toEqual([
      [null, 0, 1], ["Capítulo 1", 2, 6], ["Capítulo 2", 7, 8], ["Anexo: A/B?", 9, 11],
    ]);
  });
  it("level 2 includes the parents", () => {
    const r = chapterRanges(flattenOutline(outline), 2, 12);
    expect(r.map((x) => [x.start, x.end])).toEqual([[0, 1], [2, 2], [3, 4], [5, 6], [7, 8], [9, 11]]);
  });
  it("no bookmarks → no ranges", () => {
    expect(chapterRanges([], 1, 5)).toEqual([]);
  });
  it("safe, unique, numbered file names", () => {
    expect(fileNames([{ title: null }, { title: "Anexo: A/B?" }, { title: "Cap" }, { title: "Cap" }], "livro"))
      .toEqual(["00 - livro.pdf", "01 - Anexo A B.pdf", "02 - Cap.pdf", "03 - Cap (2).pdf"]);
  });
});
