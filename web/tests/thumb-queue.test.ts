import { describe, it, expect } from "vitest";
import { ThumbQueue } from "@/lib/pages/thumb-queue";

describe("ThumbQueue", () => {
  it("hands out the lowest wanted page first, whatever order they arrived in", () => {
    const q = new ThumbQueue();
    for (const i of [7, 2, 13, 0, 5]) q.want(i, true);
    expect([q.next(), q.next(), q.next()]).toEqual([0, 2, 5]);
  });

  it("forgets pages that scrolled away before their turn", () => {
    const q = new ThumbQueue();
    q.want(1, true); q.want(2, true); q.want(1, false);
    expect(q.next()).toBe(2);
    expect(q.next()).toBeUndefined();
  });

  it("never hands out the same page twice", () => {
    const q = new ThumbQueue();
    q.want(3, true);
    expect(q.next()).toBe(3);
    q.want(3, true);
    expect(q.next()).toBeUndefined();
  });

  it("clear() starts over for a new document", () => {
    const q = new ThumbQueue();
    q.want(0, true); q.next(); q.want(4, true);
    q.clear();
    expect(q.next()).toBeUndefined();
    q.want(0, true);
    expect(q.next()).toBe(0);
  });
});
