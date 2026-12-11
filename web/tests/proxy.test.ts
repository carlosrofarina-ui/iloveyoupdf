import { describe, it, expect, vi, beforeEach } from "vitest";
import { proxyTool } from "@/lib/proxy";

const pdf = (name = "a.pdf", size = 10) => new File([new Uint8Array(size)], name, { type: "application/pdf" });
const req = (form: FormData) => new Request("http://x/api/tools/t", { method: "POST", body: form });
const ok = (body = "%PDF", headers: Record<string, string> = { "content-type": "application/pdf" }) =>
  vi.fn(async () => new Response(body, { status: 200, headers }));

beforeEach(() => { process.env.STIRLING_URL = "http://stirling:8080"; process.env.MAX_UPLOAD_MB = "1"; });

describe("proxy /api/tools/<tool>", () => {
  it("forwards merge files in order with fixed fields to the Stirling endpoint", async () => {
    const f = new FormData(); f.append("fileInput", pdf("b.pdf")); f.append("fileInput", pdf("a.pdf"));
    const fetchMock = ok();
    const res = await proxyTool("merge-pdf", req(f), fetchMock);
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://stirling:8080/api/v1/general/merge-pdfs");
    const sent = init.body as FormData;
    expect((sent.getAll("fileInput") as File[]).map((x) => x.name)).toEqual(["b.pdf", "a.pdf"]);
    expect(sent.get("sortType")).toBe("orderProvided");
    expect(res.headers.get("content-disposition")).toContain("iloveyoupdf-merge-pdf.pdf");
  });

  it("passes upstream content-disposition through", async () => {
    const f = new FormData(); f.append("fileInput", pdf());
    const res = await proxyTool("compress-pdf", req(f), ok("x", { "content-disposition": 'attachment; filename="a_compressed.pdf"' }));
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="a_compressed.pdf"');
  });

  it("maps a field to its Stirling name and drops unknown fields", async () => {
    const f = new FormData(); f.append("fileInput", pdf()); f.append("pageOrder", "3,1,2"); f.append("evil", "1");
    const fetchMock = ok();
    await proxyTool("organize-pdf", req(f), fetchMock);
    const sent = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(sent.get("pageNumbers")).toBe("3,1,2");
    expect(sent.get("evil")).toBeNull();
  });

  it.each([
    ["unknown tool", "nope", () => { const f = new FormData(); f.append("fileInput", pdf()); return f; }, 404, "unknown_tool"],
    ["browser-only tool", "resize-image", () => new FormData(), 404, "unknown_tool"],
    ["too few files", "merge-pdf", () => { const f = new FormData(); f.append("fileInput", pdf()); return f; }, 400, "no_file"],
    ["over the size limit", "compress-pdf", () => { const f = new FormData(); f.append("fileInput", pdf("a.pdf", 2 * 1048576)); return f; }, 413, "too_large"],
    ["missing required password", "protect-pdf", () => { const f = new FormData(); f.append("fileInput", pdf()); return f; }, 400, "missing_field"],
    ["invalid select value", "rotate-pdf", () => { const f = new FormData(); f.append("fileInput", pdf()); f.append("angle", "45"); return f; }, 400, "bad_request"],
  ])("rejects %s", async (_n, tool, make, status, code) => {
    const fetchMock = ok();
    const res = await proxyTool(tool, req(make()), fetchMock);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: code });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("translates Stirling failures to error codes", async () => {
    const mk = () => { const f = new FormData(); f.append("fileInput", pdf()); f.append("password", "x"); return f; };
    const r4 = await proxyTool("unlock-pdf", req(mk()), vi.fn(async () => new Response("{}", { status: 400 })));
    expect(await r4.json()).toEqual({ error: "bad_type" });
    const r5 = await proxyTool("unlock-pdf", req(mk()), vi.fn(async () => new Response("", { status: 500 })));
    expect(await r5.json()).toEqual({ error: "upstream" });
    const down = await proxyTool("unlock-pdf", req(mk()), vi.fn(async () => { throw new TypeError("ECONNREFUSED"); }));
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ error: "unavailable" });
  });

  it("reports PDF→Excel with no tables (204) as no_tables", async () => {
    const f = new FormData(); f.append("fileInput", pdf());
    const res = await proxyTool("pdf-to-excel", req(f), vi.fn(async () => new Response(null, { status: 204 })));
    expect(await res.json()).toEqual({ error: "no_tables" });
  });

  it("sign requires the signature image and forwards it", async () => {
    const f = new FormData(); f.append("fileInput", pdf());
    expect((await proxyTool("sign-pdf", req(f), ok())).status).toBe(400);
    f.append("imageFile", new File([new Uint8Array(4)], "signature.png", { type: "image/png" }));
    const fetchMock = ok();
    expect((await proxyTool("sign-pdf", req(f), fetchMock)).status).toBe(200);
    const sent = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect((sent.get("imageFile") as File).name).toBe("signature.png");
  });
});
