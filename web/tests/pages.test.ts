import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import { formatRanges, keptPages, parseRanges } from "@/lib/pages/select";
import { extractPages, removePages } from "@/lib/pages/pdf";

async function pdf(n: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([100 + i, 100]);
  return d.save();
}
const widths = async (b: Uint8Array) => (await PDFDocument.load(b)).getPages().map((p) => p.getWidth() - 100);

describe("page selection", () => {
  it("parses lists and ranges", () => {
    expect(parseRanges("1,3-5", 6)).toEqual([0, 2, 3, 4]);
    expect(parseRanges(" 5 , 2-2;1", 6)).toEqual([0, 1, 4]);
    expect(parseRanges("4-", 6)).toEqual([3, 4, 5]);
    expect(parseRanges("", 6)).toEqual([]);
  });
  it("rejects invalid input", () => {
    for (const s of ["0", "7", "3-2", "a", "1-9", "1--2"]) expect(parseRanges(s, 6), s).toBeNull();
  });
  it("formats compact ranges", () => {
    expect(formatRanges([4, 0, 2, 3])).toBe("1,3-5");
    expect(formatRanges([])).toBe("");
    expect(parseRanges(formatRanges([0, 1, 5, 7, 8]), 9)).toEqual([0, 1, 5, 7, 8]);
  });
  it("computes kept pages", () => expect(keptPages(5, [1, 3])).toEqual([0, 2, 4]));
});

describe("page operations", () => {
  it("removes pages", async () => expect(await widths(await removePages(await pdf(5), [0, 2]))).toEqual([1, 3, 4]));
  it("refuses removing every page", async () => expect(removePages(await pdf(2), [0, 1])).rejects.toThrow());
  it("extracts into one PDF", async () => {
    const r = await extractPages(await pdf(5), [1, 4], "single", "doc");
    expect(r.name).toBe("doc-extract.pdf");
    expect(await widths(r.data)).toEqual([1, 4]);
  });
  it("extracts one PDF per page into a ZIP", async () => {
    const r = await extractPages(await pdf(3), [0, 2], "each", "doc");
    expect(r.name).toBe("doc-pages.zip");
    const text = new TextDecoder("latin1").decode(r.data);
    expect(text).toContain("doc-p1.pdf");
    expect(text).toContain("doc-p3.pdf");
  });
});
