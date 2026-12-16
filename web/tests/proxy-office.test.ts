import { describe, it, expect, vi, beforeEach } from "vitest";
import { proxyTool, officeZipOk } from "@/lib/proxy";

/** Minimal stored (uncompressed) zip with the given entry names. */
function zip(names: string[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const locals: number[] = [], central: number[] = [];
  const u16 = (a: number[], v: number) => a.push(v & 255, (v >> 8) & 255);
  const u32 = (a: number[], v: number) => { u16(a, v & 0xffff); u16(a, v >>> 16); };
  for (const n of names) {
    const nb = [...enc.encode(n)], off = locals.length;
    u32(locals, 0x04034b50); u16(locals, 20); u16(locals, 0); u16(locals, 0); u32(locals, 0); u32(locals, 0);
    u32(locals, 0); u32(locals, 0); u32(locals, 0); u16(locals, nb.length); u16(locals, 0); locals.push(...nb);
    u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0); u16(central, 0); u32(central, 0);
    u32(central, 0); u32(central, 0); u32(central, 0); u16(central, nb.length); u16(central, 0); u16(central, 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, off); central.push(...nb);
  }
  const end: number[] = [];
  u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, names.length); u16(end, names.length);
  u32(end, central.length); u32(end, locals.length); u16(end, 0);
  return new Uint8Array([...locals, ...central, ...end]);
}
const DOCX = zip(["[Content_Types].xml", "word/document.xml"]);
const PPTX = zip(["[Content_Types].xml", "ppt/presentation.xml"]);

const pdf = () => new File([new Uint8Array(10)], "a.pdf", { type: "application/pdf" });
const req = () => { const f = new FormData(); f.append("fileInput", pdf()); return new Request("http://x/api/tools/t", { method: "POST", body: f }); };
const resp = (b: BodyInit | Uint8Array | null, status = 200) => new Response(b as BodyInit | null, { status, headers: { "content-type": "application/octet-stream" } });

beforeEach(() => { process.env.STIRLING_URL = "http://stirling:8080"; process.env.MAX_UPLOAD_MB = "1"; });

describe("officeZipOk", () => {
  it("accepts real docx/pptx zips and rejects truncated, wrong or non-zip bodies", () => {
    expect(officeZipOk(DOCX, "docx")).toBe(true);
    expect(officeZipOk(PPTX, "pptx")).toBe(true);
    expect(officeZipOk(PPTX, "docx")).toBe(false);
    expect(officeZipOk(DOCX.slice(0, DOCX.length - 30), "docx")).toBe(false); // truncated: no central directory
    expect(officeZipOk(new TextEncoder().encode('{"error":"x"}'), "docx")).toBe(false);
    expect(officeZipOk(new Uint8Array(0), "pptx")).toBe(false);
  });
});

describe("proxy office outputs (pdf-to-word / pdf-to-powerpoint)", () => {
  it("returns the validated file with content-length and the right content-type", async () => {
    const res = await proxyTool("pdf-to-word", req(), vi.fn(async () => resp(DOCX)));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("wordprocessingml");
    expect(res.headers.get("content-length")).toBe(String(DOCX.length));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(DOCX);
  });

  it("retries once when the first answer is not a valid file", async () => {
    const f = vi.fn().mockResolvedValueOnce(resp(PPTX.slice(0, 40))).mockResolvedValueOnce(resp(PPTX));
    const res = await proxyTool("pdf-to-powerpoint", req(), f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PPTX);
  });

  it("retries once on a 5xx and answers 502 upstream (never 200) when both attempts fail", async () => {
    const f = vi.fn().mockResolvedValueOnce(resp("boom", 500)).mockResolvedValueOnce(resp("<html>err</html>"));
    const res = await proxyTool("pdf-to-word", req(), f);
    expect(f).toHaveBeenCalledTimes(2);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream" });
  });

  it("does not retry a 4xx (bad input)", async () => {
    const f = vi.fn(async () => resp("{}", 400));
    const res = await proxyTool("pdf-to-word", req(), f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "bad_type" });
  });
});
