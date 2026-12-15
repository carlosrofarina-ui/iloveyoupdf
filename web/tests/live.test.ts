import { describe, it, expect, beforeEach } from "vitest";
import {
  IDLE_MS, MAX_AGE_MS, MAX_PAGES, PHONE_STALE_MS, addPage, createSession, endSession, hostAlive, isToken, maxPageBytes,
  phoneStatus, ping, rateLimit, stats, subscribe, sweep, takePage, type LiveEvent,
} from "@/lib/live/store";
import { isCode } from "@/lib/relay/store";

const jpg = (n = 10) => ({ type: "image/jpeg", data: new Uint8Array(n) });
const open = (now = Date.now()) => {
  const s = createSession(now);
  if ("error" in s) throw new Error(s.error);
  return s;
};
const listen = (code: string, host: string, now = Date.now()) => {
  const ev: LiveEvent[] = [];
  const off = subscribe(code, host, (e) => ev.push(e), now);
  if (typeof off !== "function") throw new Error(off.error);
  return { ev, off };
};

describe("live scan sessions", () => {
  beforeEach(() => sweep(Number.MAX_SAFE_INTEGER));

  it("creates a short code plus two different 256-bit secrets", () => {
    const s = open(0);
    expect(isCode(s.code)).toBe(true);
    expect(isToken(s.host) && isToken(s.secret)).toBe(true);
    expect(s.host).not.toBe(s.secret);
    expect(s.expiresAt).toBe(IDLE_MS);
  });

  it("delivers pages to the computer in order, once", () => {
    const s = open(0);
    const { ev } = listen(s.code, s.host, 0);
    expect(ev[0]).toMatchObject({ type: "hello", phone: false, pages: [] });
    const a = addPage(s.code, s.secret, jpg(5), 1), b = addPage(s.code, s.secret, jpg(6), 2);
    expect(a).toMatchObject({ seq: 1, duplicate: false });
    expect(b).toMatchObject({ seq: 2 });
    expect(ev.map((e) => e.type)).toEqual(["hello", "phone", "page", "page"]);
    const id = (a as { id: string }).id;
    const got = takePage(s.code, s.host, id, 3);
    expect("data" in got && got.data.length).toBe(5);
    expect(takePage(s.code, s.host, id, 4)).toEqual({ error: "not_found" });
  });

  it("isolates sessions: wrong or swapped secrets are refused", () => {
    const s = open(), other = open();
    expect(addPage(s.code, other.secret, jpg())).toEqual({ error: "forbidden" });
    expect(addPage(s.code, s.host, jpg())).toEqual({ error: "forbidden" }); // host token can't upload
    expect(addPage(s.code, "x", jpg())).toEqual({ error: "forbidden" });
    const p = addPage(s.code, s.secret, jpg()) as { id: string };
    expect(takePage(s.code, s.secret, p.id)).toEqual({ error: "forbidden" }); // phone can't download
    expect(takePage(s.code, other.host, p.id)).toEqual({ error: "forbidden" });
    expect(takePage(other.code, other.host, p.id)).toEqual({ error: "not_found" });
    expect(subscribe(s.code, other.host, () => {})).toEqual({ error: "forbidden" });
    expect(endSession(s.code, { host: other.host })).toBe(false);
  });

  it("expires after 15 min idle, and at 60 min even if active", () => {
    const s = open(0);
    expect(phoneStatus(s.code, s.secret, IDLE_MS - 1)).toHaveProperty("expiresAt", 2 * IDLE_MS - 1);
    expect(addPage(s.code, s.secret, jpg(), 2 * IDLE_MS - 2)).toHaveProperty("seq", 1);
    const t = open(0);
    const { ev } = listen(t.code, t.host, 0);
    for (let now = 10 * 60_000; now < MAX_AGE_MS; now += 10 * 60_000) expect(ping(t.code, t.secret, undefined, now)).toEqual({ ok: true });
    expect(hostAlive(t.code, t.host, MAX_AGE_MS)).toBeNull();
    expect(ev.at(-1)).toEqual({ type: "end", reason: "expired" });
    const u = open(0);
    const { ev: uev } = listen(u.code, u.host, 0);
    expect(hostAlive(u.code, u.host, IDLE_MS - 1)).toBe(IDLE_MS); // the open computer alone doesn't extend it
    sweep(IDLE_MS);
    expect(uev.at(-1)).toEqual({ type: "end", reason: "expired" });
    expect(phoneStatus(u.code, u.secret, IDLE_MS)).toEqual({ error: "not_found" });
  });

  it("frees memory on end and tells the computer", () => {
    const before = stats().bytes;
    const s = open();
    const { ev } = listen(s.code, s.host);
    addPage(s.code, s.secret, jpg(1000));
    expect(stats().bytes).toBe(before + 1000);
    expect(endSession(s.code, { secret: s.secret }, "finished")).toBe(true);
    expect(stats().bytes).toBe(before);
    expect(ev.at(-1)).toEqual({ type: "end", reason: "finished" });
    expect(addPage(s.code, s.secret, jpg())).toEqual({ error: "not_found" });
  });

  it("enforces type, page size, page count and session bytes", () => {
    const s = open();
    expect(addPage(s.code, s.secret, { type: "application/pdf", data: new Uint8Array(3) })).toEqual({ error: "bad_type" });
    expect(addPage(s.code, s.secret, jpg(0))).toEqual({ error: "too_large" });
    expect(addPage(s.code, s.secret, jpg(maxPageBytes() + 1))).toEqual({ error: "too_large" });
    for (let i = 0; i < MAX_PAGES; i++) addPage(s.code, s.secret, jpg(1));
    expect(addPage(s.code, s.secret, jpg(1))).toEqual({ error: "too_many_pages" });
    process.env.LIVE_SESSION_MB = "0.00001"; // ~10 bytes
    try {
      const t = open();
      expect(addPage(t.code, t.secret, jpg(8))).toHaveProperty("seq", 1);
      expect(addPage(t.code, t.secret, jpg(8))).toEqual({ error: "session_full" });
    } finally {
      delete process.env.LIVE_SESSION_MB;
    }
  });

  it("does not add a resent page twice (same key)", () => {
    const s = open();
    const a = addPage(s.code, s.secret, { ...jpg(), key: "p-1" });
    const b = addPage(s.code, s.secret, { ...jpg(), key: "p-1" });
    expect(b).toMatchObject({ id: (a as { id: string }).id, duplicate: true });
    expect(phoneStatus(s.code, s.secret)).toHaveProperty("received", 1);
  });

  it("reports phone presence and progress, and notices when the phone goes quiet", () => {
    const t0 = Date.now();
    const s = open(t0);
    const { ev, off } = listen(s.code, s.host, t0);
    ping(s.code, s.secret, { n: 2, total: 3 }, t0);
    ping(s.code, s.secret, { n: 9, total: 3 }, t0 + 1); // nonsense progress is ignored
    sweep(t0 + PHONE_STALE_MS + 2);
    expect(ev.slice(1)).toEqual([{ type: "phone", connected: true }, { type: "progress", n: 2, total: 3 }, { type: "phone", connected: false }]);
    off();
    addPage(s.code, s.secret, jpg(), t0 + PHONE_STALE_MS + 3);
    expect(ev).toHaveLength(4);
  });

  it("rate limits per key in a window", () => {
    expect([1, 2, 3].map(() => rateLimit("ip-a", 2, 1000, 0))).toEqual([true, true, false]);
    expect(rateLimit("ip-b", 2, 1000, 0)).toBe(true);
    expect(rateLimit("ip-a", 2, 1000, 1000)).toBe(true);
  });
});
