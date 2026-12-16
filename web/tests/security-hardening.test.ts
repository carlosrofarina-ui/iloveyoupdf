import { describe, it, expect } from "vitest";
import { bodyTooLarge, clientIp, emailLoginLimiter } from "@/lib/account/security";
import { attachment, proxyTool } from "@/lib/proxy";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security/headers";
import { POST as relayCreate } from "@/app/api/relay/route";
import { POST as livePage } from "@/app/api/live/[code]/pages/route";
import { createSession as liveSession } from "@/lib/live/store";

describe("client address for rate limits", () => {
  it("trusts the address the proxy appended (last), not what the client sent first", () => {
    const spoofed = new Request("http://x", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.9" } });
    expect(clientIp(spoofed)).toBe("203.0.113.9");
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "203.0.113.9" } }))).toBe("203.0.113.9");
    expect(clientIp(new Request("http://x", { headers: { "x-real-ip": "198.51.100.1" } }))).toBe("198.51.100.1");
  });

  it("caps failed logins per e-mail whatever the IP", () => {
    const email = `victim-${Math.random()}@example.com`;
    const max = Number(process.env.LOGIN_MAX_PER_EMAIL ?? 20);
    for (let i = 0; i < max; i++) expect(emailLoginLimiter.hit(email)).toBe(true);
    expect(emailLoginLimiter.hit(email)).toBe(false);
  });
});

describe("request body limits (before buffering)", () => {
  const req = (headers: Record<string, string>) => new Request("http://x/api", { method: "POST", headers });
  it("413 over the limit, 411 for a streamed body without length, null otherwise", () => {
    expect(bodyTooLarge(req({ "content-length": "11" }), 10)?.status).toBe(413);
    expect(bodyTooLarge(req({ "transfer-encoding": "chunked" }), 10)?.status).toBe(411);
    expect(bodyTooLarge(req({ "content-length": "abc" }), 10)?.status).toBe(400);
    expect(bodyTooLarge(req({ "content-length": "10" }), 10)).toBeNull();
    expect(bodyTooLarge(req({}), 10)).toBeNull();
  });

  it("the tool proxy refuses a chunked upload without reading it", async () => {
    let called = false;
    const r = await proxyTool("compress-pdf", req({ "transfer-encoding": "chunked", "content-type": "multipart/form-data; boundary=x" }), (async () => { called = true; return new Response("x"); }) as typeof fetch);
    expect(r.status).toBe(411);
    expect(called).toBe(false);
  });

  it("live scanner refuses a page whose declared size is over the limit", async () => {
    const s = liveSession();
    if ("error" in s) throw new Error(s.error);
    const r = await livePage(new Request(`http://x/api/live/${s.code}/pages`, {
      method: "POST", headers: { "content-length": String(500 * 1024 * 1024), "x-live-secret": s.secret, "content-type": "image/jpeg", "x-forwarded-for": "192.0.2.77" },
    }), { params: Promise.resolve({ code: s.code }) });
    expect(r.status).toBe(413);
  });
});

describe("relay sessions", () => {
  it("are rate limited per IP (12 every 10 minutes)", async () => {
    const make = () => relayCreate(new Request("http://x/api/relay", { method: "POST", headers: { "x-forwarded-for": "192.0.2.10" } }));
    for (let i = 0; i < 12; i++) expect((await make()).status).toBe(200);
    expect((await make()).status).toBe(429);
    // another client is not affected
    expect((await relayCreate(new Request("http://x/api/relay", { method: "POST", headers: { "x-forwarded-for": "192.0.2.11" } }))).status).toBe(200);
  });
});

describe("tool results are downloads", () => {
  it("turns inline into attachment, keeps the file name, rejects header injection", () => {
    expect(attachment('inline; filename="a.html"', "x.pdf")).toBe('attachment; filename="a.html"');
    expect(attachment('attachment; filename="b.pdf"', "x.pdf")).toBe('attachment; filename="b.pdf"');
    expect(attachment("inline; filename=a\r\nSet-Cookie: x=1", "x.pdf")).toBe('attachment; filename="x.pdf"');
    expect(attachment(null, "iloveyoupdf-ocr.pdf")).toBe('attachment; filename="iloveyoupdf-ocr.pdf"');
  });

  it("proxy answers with nosniff and attachment even if Stirling says inline", async () => {
    const form = new FormData();
    form.append("fileInput", new File([new Uint8Array([37, 80, 68, 70])], "a.pdf", { type: "application/pdf" }));
    form.append("optimizeLevel", "2");
    const up = async () => new Response("<html><script>alert(1)</script>", { headers: { "content-type": "text/html", "content-disposition": "inline; filename=x.html" } });
    const r = await proxyTool("compress-pdf", new Request("http://x/api/tools/compress-pdf", { method: "POST", body: form }), up as typeof fetch);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-disposition")).toMatch(/^attachment;/);
  });
});

describe("browser security headers", () => {
  it("send CSP without eval in production, no framing, nosniff, camera only for this site", () => {
    const h = Object.fromEntries(securityHeaders(false).map((x) => [x.key, x.value]));
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(h["Content-Security-Policy"]).not.toContain("'unsafe-eval'");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Permissions-Policy"]).toContain("camera=(self)");
    expect(h["Permissions-Policy"]).toContain("microphone=()");
    expect(h["Strict-Transport-Security"]).toBeUndefined();
    expect(contentSecurityPolicy(true)).toContain("'unsafe-eval'");
  });
});
