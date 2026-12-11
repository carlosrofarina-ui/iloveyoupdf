import { describe, it, expect } from "vitest";
import {
  PRESETS, SCAN, STEP_TOOLS, flowAccept, flowName, loadFlows, runBatch, runFlow, saveFlows, step, upsertFlow, validate,
  type Exec, type Item, type Progress,
} from "@/lib/flows/model";
import { getTool } from "@/lib/tools";

const item = (s: string, name = "a.pdf"): Item => ({ blob: new Blob([s]), name });
/** Fake executor: appends the tool id to the content, so the chain is visible in the output. */
const exec: Exec = async (st, input) => item(`${(await Promise.all(input.map((i) => i.blob.text()))).join("+")}>${st.tool}`, `${st.tool}.pdf`);

describe("flows: validation", () => {
  it("accepts the presets once required fields are filled", () => {
    for (const p of PRESETS) {
      const steps = p.steps.map((s) => (s.tool === "protect-pdf" ? step(s.tool, { password: "x" }) : s));
      expect(validate(steps), p.id).toBeNull();
    }
  });
  it("rejects empty flows, non-PDF in the middle and missing required fields", () => {
    expect(validate([])).toEqual({ step: -1, code: "empty" });
    expect(validate([step("compress-pdf"), step("word-to-pdf")])).toEqual({ step: 1, code: "chain" });
    expect(validate([step("pdf-to-word"), step("compress-pdf")])).toEqual({ step: 1, code: "chain" });
    expect(validate([step("compress-pdf"), step("protect-pdf")])).toEqual({ step: 1, code: "missing_field" });
    expect(validate([step("nope")])).toEqual({ step: 0, code: "unknown" });
    expect(validate([step(SCAN), step("ocr-pdf"), step("pdf-to-word")])).toBeNull();
  });
  it("every step tool exists", () => {
    for (const id of STEP_TOOLS) if (id !== SCAN) expect(getTool(id), id).toBeTruthy();
  });
  it("picks the file types of the first step", () => {
    expect(flowAccept([step(SCAN)])).toBe("image/*");
    expect(flowAccept([step("word-to-pdf")])).toContain(".docx");
    expect(flowAccept([step("compress-pdf")])).toContain("application/pdf");
  });
});

describe("flows: chaining", () => {
  it("feeds each step's output into the next and reports progress per step", async () => {
    const events: string[] = [];
    const out = await runFlow([item("doc")], [step("repair-pdf"), step("compress-pdf"), step("protect-pdf", { password: "1" })], exec,
      (p) => events.push(`${p.step}:${p.state}`));
    expect(await out.blob.text()).toBe("doc>repair-pdf>compress-pdf>protect-pdf");
    expect(events).toEqual(["0:running", "0:done", "1:running", "1:done", "2:running", "2:done"]);
  });
  it("gives every input file to the first step only", async () => {
    const seen: number[] = [];
    const counting: Exec = async (st, input, i) => { seen[i] = input.length; return exec(st, input, i); };
    const out = await runFlow([item("p1", "1.jpg"), item("p2", "2.jpg")], [step(SCAN), step("ocr-pdf")], counting);
    expect(seen).toEqual([2, 1]);
    expect(await out.blob.text()).toBe("p1+p2>scan>ocr-pdf");
  });
  it("stops at the failing step with its error code", async () => {
    const failing: Exec = async (st, input, i) => { if (st.tool === "compress-pdf") throw new Error("too_large"); return exec(st, input, i); };
    const events: string[] = [];
    await expect(runFlow([item("x")], [step("repair-pdf"), step("compress-pdf"), step("page-numbers")], failing, (p) => events.push(`${p.step}:${p.state}`)))
      .rejects.toMatchObject({ step: 1, code: "too_large" });
    expect(events).toEqual(["0:running", "0:done", "1:running", "1:error"]);
  });
});

describe("flows: batch", () => {
  it("runs the flow on each file and keeps going after a failure", async () => {
    const flaky: Exec = async (st, input, i) => {
      if ((await input[0].blob.text()).startsWith("bad") && st.tool === "ocr-pdf") throw new Error("upstream");
      return exec(st, input, i);
    };
    const progress: Progress[] = [];
    const res = await runBatch([item("a"), item("bad"), item("c")], [step("repair-pdf"), step("ocr-pdf")], flaky, (p) => progress.push(p));
    expect(res.map((r) => r.ok)).toEqual([true, false, true]);
    expect(res[1]).toEqual({ ok: false, step: 1, code: "upstream" });
    expect(res[0].ok && (await res[0].item.blob.text())).toBe("a>repair-pdf>ocr-pdf");
    expect(res[2].ok && (await res[2].item.blob.text())).toBe("c>repair-pdf>ocr-pdf");
    expect(progress.filter((p) => p.state === "done").map((p) => `${p.file}.${p.step}`)).toEqual(["0.0", "0.1", "1.0", "2.0", "2.1"]);
  });
});

describe("flows: storage", () => {
  const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
  it("saves named flows without passwords", () => {
    const s = mem();
    const list = upsertFlow([], { id: "f1", name: "  Contratos  ", steps: [step("compress-pdf"), step("protect-pdf", { password: "segredo" })] });
    saveFlows(list, s);
    expect(s.m.get("ilyp.flows")).not.toContain("segredo");
    const back = loadFlows(s);
    expect(back[0].name).toBe("Contratos");
    expect(back[0].steps.map((x) => x.tool)).toEqual(["compress-pdf", "protect-pdf"]);
    expect(back[0].steps[0].values).toEqual({ optimizeLevel: "5" });
  });
  it("replaces a flow with the same id and survives bad data", () => {
    const l = upsertFlow(upsertFlow([], { id: "a", name: "A", steps: [] }), { id: "a", name: "B", steps: [] });
    expect(l).toHaveLength(1);
    expect(l[0].name).toBe("B");
    expect(loadFlows({ getItem: () => "{oops", setItem: () => {} })).toEqual([]);
  });
  it("names the result after the input and the last step's extension", () => {
    expect(flowName("Relatório.final.docx", "x.pdf")).toBe("Relatório.final-iloveyoupdf.pdf");
    expect(flowName("scan.jpg", "out.DOCX")).toBe("scan-iloveyoupdf.docx");
  });
});
