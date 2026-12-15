import { describe, it, expect } from "vitest";
import { saveDraft, loadDraft, clearDraft, draftOf } from "@/lib/operations-client";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe("option drafts", () => {
  it("keeps changed options but never passwords or invalid choices", () => {
    expect(draftOf("watermark", { watermarkText: "CONFIDENCIAL", fontSize: "30", opacity: "0.8" })).toEqual({ watermarkText: "CONFIDENCIAL", opacity: "0.8" });
    expect(draftOf("protect-pdf", { password: "segredo" })).toEqual({});
    expect(draftOf("rotate-pdf", { angle: "45" })).toEqual({});
  });

  it("survives a reload and expires after 30 days", () => {
    const s = mem();
    saveDraft(s, "page-numbers", { position: "2", startingNumber: "5", customText: "{n}" }, 1000);
    expect(loadDraft(s, "page-numbers", 2000)).toEqual({ position: "2", startingNumber: "5" });
    expect(loadDraft(s, "page-numbers", 1000 + 31 * 86_400_000)).toBeNull();
    expect(s.m.size).toBe(0);
  });

  it("clears the draft when the form is back to defaults or on request", () => {
    const s = mem();
    saveDraft(s, "compress-pdf", { optimizeLevel: "8" });
    saveDraft(s, "compress-pdf", { optimizeLevel: "5" });
    expect(loadDraft(s, "compress-pdf")).toBeNull();
    saveDraft(s, "compress-pdf", { optimizeLevel: "8" });
    clearDraft(s, "compress-pdf");
    expect(loadDraft(s, "compress-pdf")).toBeNull();
    s.setItem("ilyp:draft:compress-pdf", "{bad json");
    expect(loadDraft(s, "compress-pdf")).toBeNull();
  });
});
