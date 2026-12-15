import { describe, it, expect } from "vitest";
import { LiveQueue, backoff } from "@/lib/live/queue";

const blob = (s: string) => new Blob([s], { type: "image/jpeg" });

function harness(statuses: (number | "throw")[]) {
  const calls: { key: string; secret: string }[] = [];
  const q = new LiveQueue({
    url: "/api/live/abc/pages",
    secret: "s3cret",
    sleep: async () => {},
    fetch: async (_u, init) => {
      const h = init.headers as Record<string, string>;
      calls.push({ key: h["X-Page-Key"], secret: h["X-Live-Secret"] });
      const s = statuses.shift() ?? 201;
      if (s === "throw") throw new TypeError("offline");
      return { status: s, ok: s < 300 };
    },
  });
  return { q, calls };
}

describe("live send queue", () => {
  it("sends pages in order with the secret", async () => {
    const { q, calls } = harness([201, 201]);
    const a = q.add(blob("1"), "a");
    const b = q.add(blob("2"), "b");
    await q.run();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.map((c) => c.key)).toEqual([a, b]);
    expect(calls.every((c) => c.secret === "s3cret")).toBe(true);
    expect(q.items.map((i) => i.state)).toEqual(["sent", "sent"]);
    expect(q.progress()).toEqual({ pending: 0, sent: 2, total: 2 });
  });

  it("retries the same page (same key) when the network drops or the server is busy", async () => {
    const { q, calls } = harness(["throw", 503, 429, 201]);
    q.add(blob("1"), "k1");
    await new Promise((r) => setTimeout(r, 0));
    await q.run();
    expect(calls.map((c) => c.key)).toEqual(["k1", "k1", "k1", "k1"]);
    expect(q.items[0].state).toBe("sent");
    expect(q.retrying).toBe(false);
  });

  it("skips a page the server can never take, and stops when the session is over", async () => {
    const { q } = harness([413, 201, 404]);
    q.add(blob("big"), "1");
    q.add(blob("ok"), "2");
    q.add(blob("late"), "3");
    q.add(blob("never"), "4");
    await new Promise((r) => setTimeout(r, 0));
    await q.run();
    expect(q.items.map((i) => [i.state, i.error])).toEqual([["failed", "too_large"], ["sent", undefined], ["failed", "ended"], ["queued", undefined]]);
    expect(q.fatal).toBe("ended");
  });

  it("backs off exponentially up to 15 s", () => {
    expect([0, 1, 2, 3, 4, 9].map(backoff)).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
  });
});
