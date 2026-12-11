import { describe, it, expect } from "vitest";
import { diffLines, moveItem } from "@/lib/diff";
import { fileNameFrom } from "@/lib/upload";
import { accepts, getTool } from "@/lib/tools";

describe("helpers", () => {
  it("diffs lines", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([
      { op: "same", text: "a" }, { op: "del", text: "b" }, { op: "add", text: "x" }, { op: "same", text: "c" },
    ]);
  });
  it("moves items and ignores out-of-range", () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2], 0, -1)).toEqual([1, 2]);
  });
  it("reads file names from content-disposition", () => {
    expect(fileNameFrom('attachment; filename="a b.pdf"', "x")).toBe("a b.pdf");
    expect(fileNameFrom("attachment; filename*=UTF-8''caf%C3%A9.pdf", "x")).toBe("café.pdf");
    expect(fileNameFrom(null, "x")).toBe("x");
  });
  it("matches accepted file types", () => {
    expect(accepts(getTool("word-to-pdf")!, "Doc.DOCX", "")).toBe(true);
    expect(accepts(getTool("merge-pdf")!, "a.png", "image/png")).toBe(false);
  });
});
