import { describe, it, expect } from "vitest";
import { runQueue, checkBatch, uniqueNames, BatchError, isBatchTool, BATCH_TOOLS } from "@/lib/batch";
import { getTool } from "@/lib/tools";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("batch queue", () => {
  it("never runs more than `concurrency` items at once and keeps order of results", async () => {
    let live = 0, peak = 0;
    const out = await runQueue([30, 5, 20, 1, 10], async (ms) => {
      live++; peak = Math.max(peak, live);
      await sleep(ms);
      live--;
      return ms * 2;
    }, { concurrency: 2 });
    expect(peak).toBe(2);
    expect(out.map((s) => (s.status === "done" ? s.result : null))).toEqual([60, 10, 40, 2, 20]);
  });

  it("reports an error per file and goes on with the rest", async () => {
    const seen: string[] = [];
    const out = await runQueue(["a", "b", "c"], async (x) => {
      if (x === "b") throw new BatchError("too_large");
      if (x === "c") throw new Error("boom");
      return x;
    }, { onUpdate: (i, s) => seen.push(`${i}:${s.status}`) });
    expect(out).toEqual([{ status: "done", result: "a" }, { status: "error", code: "too_large" }, { status: "error", code: "upstream" }]);
    expect(seen).toContain("1:running");
    expect(seen).toContain("1:error");
  });

  it("forwards progress and handles cancellation and empty input", async () => {
    const pcts: number[] = [];
    await runQueue([1], async (_x, _i, p) => { p(50); p(100); }, { onUpdate: (_i, s) => { if (s.status === "running") pcts.push(s.pct); } });
    expect(pcts).toEqual([0, 50, 100]);
    const ac = new AbortController();
    ac.abort();
    expect(await runQueue([1, 2], async (x) => x, { signal: ac.signal })).toEqual([{ status: "error", code: "cancelled" }, { status: "error", code: "cancelled" }]);
    expect(await runQueue([], async (x) => x)).toEqual([]);
  });

  it("checks the file count and the per-file upload limit", () => {
    expect(checkBatch([{ size: 10 }], 1)).toBeNull();
    expect(checkBatch(Array(21).fill({ size: 1 }), 1, 20)).toBe("too_many_files");
    expect(checkBatch([{ size: 2 * 1048576 }], 1)).toBe("too_large");
  });

  it("makes ZIP entry names unique", () => {
    expect(uniqueNames(["a.pdf", "A.pdf", "a.pdf", "b"])).toEqual(["a.pdf", "A (2).pdf", "a (3).pdf", "b"]);
  });

  it("only lists existing single-file server tools", () => {
    for (const id of BATCH_TOOLS) {
      const t = getTool(id);
      expect(t, id).toBeDefined();
      expect(t!.max, id).toBe(1);
      expect(t!.runner, id).toBe("server");
    }
    expect(isBatchTool("merge-pdf")).toBe(false);
  });
});
