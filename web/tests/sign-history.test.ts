import { describe, it, expect } from "vitest";
import { history, commit, replace, checkpoint, undo, redo, canUndo, canRedo } from "@/lib/sign/history";
import { draftKey, parseDraft, serializeDraft } from "@/lib/sign/draft";

describe("history stack", () => {
  it("commits, undoes and redoes in order", () => {
    let h = history<number[]>([]);
    h = commit(h, [1]);
    h = commit(h, [1, 2]);
    expect(h.present).toEqual([1, 2]);
    h = undo(h);
    expect(h.present).toEqual([1]);
    h = undo(h);
    expect(h.present).toEqual([]);
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h);
    h = redo(h);
    h = redo(h);
    expect(h.present).toEqual([1, 2]);
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
  });

  it("a new action after undo drops the redo branch", () => {
    let h = commit(commit(history("a"), "b"), "c");
    h = undo(h);
    h = commit(h, "x");
    expect(canRedo(h)).toBe(false);
    expect(undo(h).present).toBe("b");
  });

  it("a drag is one step: checkpoint once, replace many times", () => {
    let h = commit(history({ x: 0 }), { x: 1 });
    h = checkpoint(h);
    for (let i = 2; i < 10; i++) h = replace(h, { x: i });
    expect(h.present).toEqual({ x: 9 });
    expect(undo(h).present).toEqual({ x: 1 });
    expect(undo(undo(h)).present).toEqual({ x: 0 });
  });

  it("a checkpoint with no change afterwards adds no empty step", () => {
    let h = commit(history(1), 2);
    h = checkpoint(h);
    h = checkpoint(h); // a click without movement must not pile up steps
    expect(h.past.length).toBe(1);
    expect(undo(h).present).toBe(1);
  });

  it("committing the same value is a no-op", () => {
    const h = commit(history(1), 2);
    expect(commit(h, 2)).toBe(h);
  });

  it("keeps at most `limit` steps", () => {
    let h = history(0, 3);
    for (let i = 1; i <= 10; i++) h = commit(h, i);
    expect(h.past).toEqual([7, 8, 9]);
  });
});

describe("local draft", () => {
  it("is keyed by file hash and round-trips", () => {
    expect(draftKey("abc")).toBe("ilyp.sign.draft.abc");
    const objs = [{ id: 1, page: 0, x: 0.1, y: 0.2, w: 0.3, h: 0.1, angle: 0, asset: { id: "a", url: "data:image/png;base64,AA", w: 10, h: 5, kind: "sig" as const } }];
    const s = serializeDraft("contrato.pdf", 2, objs, 1000);
    expect(parseDraft(s, 2, 1000)?.objs).toEqual(objs);
  });

  it("rejects drafts for another page count, expired, empty or broken", () => {
    const objs = [{ id: 1, page: 3, x: 0, y: 0, w: 0.1, h: 0.1, angle: 0, asset: { id: "a", url: "data:image/png;base64,AA", w: 1, h: 1, kind: "sig" as const } }];
    expect(parseDraft(serializeDraft("a.pdf", 2, objs, 0), 2, 0)).toBeNull(); // page 3 does not exist
    expect(parseDraft(serializeDraft("a.pdf", 5, objs, 0), 5, 31 * 86400e3)).toBeNull();
    expect(parseDraft(serializeDraft("a.pdf", 5, [], 0), 5, 0)).toBeNull();
    expect(parseDraft("{nope", 5, 0)).toBeNull();
    expect(parseDraft(null, 5, 0)).toBeNull();
    const bad = JSON.stringify({ v: 1, at: 0, pages: 5, name: "a", objs: [{ ...objs[0], asset: { ...objs[0].asset, url: "javascript:alert(1)" } }] });
    expect(parseDraft(bad, 5, 0)).toBeNull();
  });
});
