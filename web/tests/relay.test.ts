import { describe, it, expect, beforeEach } from "vitest";
import { TTL_MS, MAX_FILES, addFile, createSession, endSession, getSession, isCode, sweep, takeFile } from "@/lib/relay/store";

const pdf = (n = 10) => ({ name: "scan.pdf", type: "application/pdf", data: new Uint8Array(n) });
const open = (now = 0) => {
  const s = createSession(now);
  if ("error" in s) throw new Error(s.error);
  return s;
};

describe("relay sessions", () => {
  beforeEach(() => sweep(Number.MAX_SAFE_INTEGER));

  it("creates random 10-char codes that expire in 15 minutes", () => {
    const a = open(1000), b = open(1000);
    expect(isCode(a.code)).toBe(true);
    expect(a.code).not.toBe(b.code);
    expect(a.expiresAt).toBe(1000 + 15 * 60 * 1000);
  });

  it("expires: no listing, no upload, no download after the TTL", () => {
    const s = open(0);
    const up = addFile(s.code, pdf(), 1000);
    expect("id" in up).toBe(true);
    expect(getSession(s.code, TTL_MS - 1)?.files).toHaveLength(1);
    expect(getSession(s.code, TTL_MS)).toBeNull();
    expect(addFile(s.code, pdf(), TTL_MS + 1)).toEqual({ error: "not_found" });
    expect(takeFile(s.code, (up as { id: string }).id, TTL_MS + 1)).toBeNull();
  });

  it("sweep frees expired sessions' memory", () => {
    const s = open(0);
    addFile(s.code, pdf(100), 0);
    expect(sweep(1)).toBeGreaterThanOrEqual(100);
    sweep(TTL_MS + 1);
    expect(getSession(s.code, 0)).toBeNull();
  });

  it("hands each file over exactly once", () => {
    const s = open(0);
    const { id } = addFile(s.code, pdf(5), 0) as { id: string };
    expect(takeFile(s.code, id, 1)?.data.length).toBe(5);
    expect(takeFile(s.code, id, 2)).toBeNull();
    expect(getSession(s.code, 3)?.files).toEqual([]);
  });

  it("enforces type, size and count limits", () => {
    const s = open(0);
    expect(addFile(s.code, { ...pdf(), type: "text/html" }, 0)).toEqual({ error: "bad_type" });
    expect(addFile(s.code, pdf(51 * 1024 * 1024), 0)).toEqual({ error: "too_large" });
    for (let i = 0; i < MAX_FILES; i++) addFile(s.code, pdf(), 0);
    expect(addFile(s.code, pdf(), 0)).toEqual({ error: "too_many_files" });
  });

  it("rejects unknown codes and ends sessions", () => {
    expect(addFile("zzzzzzzzzz", pdf(), 0)).toEqual({ error: "not_found" });
    const s = open(0);
    endSession(s.code);
    expect(getSession(s.code, 0)).toBeNull();
  });

  it("sanitises file names", () => {
    const s = open(0);
    addFile(s.code, { ...pdf(), name: '../../etc/"x".pdf' }, 0);
    expect(getSession(s.code, 0)?.files[0].name).toBe(".._.._etc__x_.pdf");
  });
});
