import { describe, it, expect } from "vitest";
import { RateLimiter, sameOrigin, validEmail, validPassword, hashPassword, verifyPassword, clientIp } from "@/lib/account/security";
import { enabledProviders, authorizeUrl } from "@/lib/account/cloud";
import { validFields } from "@/lib/account/signreq";

describe("account security", () => {
  it("hashes passwords with bcrypt and verifies them", async () => {
    const h = await hashPassword("senha1234");
    expect(h).toMatch(/^\$2[aby]\$11\$/);
    expect(await verifyPassword("senha1234", h)).toBe(true);
    expect(await verifyPassword("senha12345", h)).toBe(false);
  });

  it("validates e-mail and password strength", () => {
    expect(validEmail("a@b.co")).toBe(true);
    expect(validEmail("nope")).toBe(false);
    expect(validPassword("short1")).toBe(false);
    expect(validPassword("onlyletters")).toBe(false);
    expect(validPassword("letras123")).toBe(true);
  });

  it("rate limits per key within the window", () => {
    let t = 0;
    const rl = new RateLimiter(3, 1000, () => t);
    expect([rl.hit("k"), rl.hit("k"), rl.hit("k"), rl.hit("k")]).toEqual([true, true, true, false]);
    expect(rl.hit("other")).toBe(true);
    t = 1001;
    expect(rl.hit("k")).toBe(true);
  });

  it("blocks cross-site writes (CSRF) and allows same-origin", () => {
    const req = (h: Record<string, string>, method = "POST") => new Request("http://site.test/api/history", { method, headers: { host: "site.test", ...h } });
    expect(sameOrigin(req({ origin: "http://site.test" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://evil.test" }))).toBe(false);
    expect(sameOrigin(req({ "sec-fetch-site": "cross-site", origin: "http://site.test" }))).toBe(false);
    expect(sameOrigin(req({}))).toBe(false);
    expect(sameOrigin(req({}, "GET"))).toBe(true);
    expect(sameOrigin(req({ origin: "https://iloveyoupdf.org", "x-forwarded-host": "iloveyoupdf.org" }))).toBe(true);
  });

  it("takes the client IP from the proxy headers", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } }))).toBe("10.0.0.1");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});

describe("cloud export", () => {
  it("is off unless both OAuth credentials (and AUTH_SECRET, the encryption key) are set", () => {
    const all = { GDRIVE_CLIENT_ID: "x", GDRIVE_CLIENT_SECRET: "y", DROPBOX_CLIENT_ID: "d", DROPBOX_CLIENT_SECRET: "s" };
    expect(enabledProviders({})).toEqual([]);
    expect(enabledProviders({ GDRIVE_CLIENT_ID: "x", AUTH_SECRET: "k" })).toEqual([]);
    expect(enabledProviders(all)).toEqual([]);
    expect(enabledProviders({ ...all, AUTH_SECRET: "k" })).toEqual(["gdrive", "dropbox"]);
  });

  it("builds the consent URL with the drive.file scope and state", () => {
    process.env.GDRIVE_CLIENT_ID = "cid";
    const u = new URL(authorizeUrl("gdrive", "https://iloveyoupdf.org", "st8"));
    expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
    expect(u.searchParams.get("redirect_uri")).toBe("https://iloveyoupdf.org/api/cloud/gdrive/callback");
    expect(u.searchParams.get("state")).toBe("st8");
    delete process.env.GDRIVE_CLIENT_ID;
  });
});

describe("sign request fields", () => {
  it("accepts page fractions inside the page and rejects the rest", () => {
    expect(validFields([{ page: 0, x: 0.1, y: 0.8, w: 0.3, h: 0.08 }], 1)).toHaveLength(1);
    expect(validFields([], 1)).toBeNull();
    expect(validFields([{ page: 1, x: 0.1, y: 0.1, w: 0.3, h: 0.1 }], 1)).toBeNull();
    expect(validFields([{ page: 0, x: 0.9, y: 0.1, w: 0.3, h: 0.1 }], 1)).toBeNull();
    expect(validFields([{ page: 0, x: "1", y: 0.1, w: 0.3, h: 0.1 }], 1)).toBeNull();
    expect(validFields("nope", 1)).toBeNull();
  });
});
