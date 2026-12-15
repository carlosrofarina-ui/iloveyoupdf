import { describe, it, expect } from "vitest";
import { myers, comparePages, stepHunk } from "@/lib/compare";

const apply = (a: string[], b: string[]) => {
  const ops = myers(a, b);
  const outA: string[] = [], outB: string[] = [];
  let i = 0, j = 0;
  for (const o of ops) {
    if (o === "same") { outA.push(a[i++]); outB.push(b[j++]); }
    else if (o === "del") outA.push(a[i++]);
    else outB.push(b[j++]);
  }
  return { ops, outA, outB, edits: ops.filter((o) => o !== "same").length };
};

describe("myers diff", () => {
  it("reconstructs both sides with a minimal edit script", () => {
    const a = "a b c a b b a".split(" "), b = "c b a b a c".split(" ");
    const r = apply(a, b);
    expect(r.outA).toEqual(a);
    expect(r.outB).toEqual(b);
    expect(r.edits).toBe(5); // classic Myers example: D = 5
  });

  it("handles empty sides and identical input", () => {
    expect(myers([], ["x"])).toEqual(["add"]);
    expect(myers(["x"], [])).toEqual(["del"]);
    expect(myers(["x", "y"], ["x", "y"])).toEqual(["same", "same"]);
  });

  it("falls back to replace when the edit budget is exceeded", () => {
    const ops = myers(["k", "a", "b"], ["k", "c", "d"], 1);
    expect(ops).toEqual(["same", "del", "del", "add", "add"]);
  });
});

describe("comparePages", () => {
  it("finds added, removed and changed words with their pages", () => {
    const c = comparePages(
      ["O contrato vale por 12 meses", "Multa de 10% ao mês"],
      ["O contrato vale por 24 meses", "Multa de 10% ao mês", "Assinado em Lisboa"],
    );
    expect(c.summary).toEqual({ added: 1, removed: 0, changed: 1 });
    expect(c.hunks[0]).toMatchObject({ kind: "changed", leftPage: 0, rightPage: 0, removed: "12", added: "24" });
    expect(c.hunks[1]).toMatchObject({ kind: "added", rightPage: 2, added: "Assinado em Lisboa" });
    expect(c.left[0].map((s) => s.kind)).toEqual(["same", "changed", "same"]);
    expect(c.left[0].map((s) => s.text).join("")).toBe("O contrato vale por 12 meses");
    expect(c.right[2]).toEqual([{ text: "Assinado em Lisboa", kind: "added", hunk: 1 }]);
  });

  it("reports removed text only on the left", () => {
    const c = comparePages(["um dois três"], ["um três"]);
    expect(c.summary).toEqual({ added: 0, removed: 1, changed: 0 });
    expect(c.right[0].every((s) => s.kind === "same")).toBe(true);
  });

  it("has no differences for the same text, whatever the whitespace", () => {
    const c = comparePages(["a  b\nc"], ["a b c"]);
    expect(c.hunks).toEqual([]);
  });

  it("steps through differences with wrap-around", () => {
    expect(stepHunk(-1, 3, 1)).toBe(0);
    expect(stepHunk(-1, 3, -1)).toBe(2);
    expect(stepHunk(2, 3, 1)).toBe(0);
    expect(stepHunk(0, 3, -1)).toBe(2);
    expect(stepHunk(0, 0, 1)).toBe(-1);
  });
});
