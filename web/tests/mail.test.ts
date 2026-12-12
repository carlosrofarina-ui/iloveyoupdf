import { describe, it, expect, afterEach } from "vitest";
import nodemailer from "nodemailer";
import { renderMail, mailLang } from "@/lib/mail/templates";
import { allowMail, mailLimits, sendMail, setTransportForTests, smtpEnabled } from "@/lib/mail/mailer";
import { seal, open } from "@/lib/account/secretbox";
import { RateLimiter } from "@/lib/account/security";

describe("e-mail templates", () => {
  it("speaks pt-BR, es and en; every other locale falls back to en", () => {
    expect(mailLang("pt-BR")).toBe("pt-BR");
    expect(mailLang("es")).toBe("es");
    expect(mailLang("fr")).toBe("en");
    expect(mailLang(undefined)).toBe("en");
    expect(renderMail("reset", "pt-BR", { url: "https://x/r" }).subject).toMatch(/Redefinir sua senha/);
    expect(renderMail("reset", "es", { url: "https://x/r" }).subject).toMatch(/Restablece/);
    expect(renderMail("reset", "ja", { url: "https://x/r" }).subject).toMatch(/Reset your/);
  });

  it("has HTML with the brand, the button link and a plain-text alternative", () => {
    const m = renderMail("verify", "en", { url: "https://iloveyoupdf.org/en/verify-email?token=abc", name: "Ana" });
    expect(m.html).toContain("#FF2D46");
    expect(m.html).toContain('href="https://iloveyoupdf.org/en/verify-email?token=abc"');
    expect(m.html).toContain("<!DOCTYPE html>");
    expect(m.text).toContain("https://iloveyoupdf.org/en/verify-email?token=abc");
    expect(m.text).toContain("Hi Ana!");
    expect(m.text).not.toContain("<");
  });

  it("escapes user-provided values and keeps subjects on one line", () => {
    const m = renderMail("signRequest", "en", { url: "https://x/s/t", owner: "<script>x</script>", file: "a\r\nBcc: evil@x.com.pdf", expires: "May 1" });
    expect(m.html).not.toContain("<script>x");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
});

describe("mailer", () => {
  afterEach(() => setTransportForTests(null));

  it("is off without SMTP_HOST/SMTP_FROM", () => {
    expect(smtpEnabled({})).toBe(false);
    expect(smtpEnabled({ SMTP_HOST: "smtp-relay.brevo.com" })).toBe(false);
    expect(smtpEnabled({ SMTP_HOST: "smtp-relay.brevo.com", SMTP_FROM: "a@b.c" })).toBe(true);
  });

  it("returns false (no throw) when SMTP is off", async () => {
    expect(await sendMail({ to: "a@b.c", subject: "s", html: "<p>h</p>", text: "t" })).toBe(false);
  });

  it("sends through the configured transport (json transport as fake SMTP)", async () => {
    const sent: unknown[] = [];
    const t = nodemailer.createTransport({ jsonTransport: true });
    const orig = t.sendMail.bind(t);
    t.sendMail = ((m: Parameters<typeof orig>[0]) => { sent.push(m); return orig(m); }) as typeof t.sendMail;
    setTransportForTests(t);
    const m = renderMail("reset", "es", { url: "https://x/r?token=1" });
    expect(await sendMail({ to: "ana@example.com", ...m })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "ana@example.com", subject: m.subject, text: m.text, html: m.html });
  });

  it("rate limits per user, per IP and per recipient", () => {
    mailLimits.user = new RateLimiter(2, 60_000);
    mailLimits.ip = new RateLimiter(3, 60_000);
    mailLimits.to = new RateLimiter(5, 60_000);
    expect(allowMail({ user: "u1", ip: "1.1.1.1", to: "a@x.com" })).toBe(true);
    expect(allowMail({ user: "u1", ip: "1.1.1.1", to: "b@x.com" })).toBe(true);
    expect(allowMail({ user: "u1", ip: "1.1.1.1", to: "c@x.com" })).toBe(false); // user over
    expect(allowMail({ user: "u2", ip: "1.1.1.1", to: "d@x.com" })).toBe(false); // IP over (4th)
    expect(allowMail({ user: "u3", ip: "2.2.2.2", to: "A@X.com" })).toBe(true);
    mailLimits.to = new RateLimiter(1, 60_000);
    expect(allowMail({ to: "z@x.com" })).toBe(true);
    expect(allowMail({ to: "Z@x.com" })).toBe(false); // same recipient, case-insensitive
  });
});

describe("secretbox (OAuth tokens at rest)", () => {
  const S = "test-secret-0123456789";
  it("round-trips and never stores the plain token", () => {
    const c = seal("ya29.token-value", "cloud-tokens", S);
    expect(c).not.toContain("ya29");
    expect(c.startsWith("v1.")).toBe(true);
    expect(open(c, "cloud-tokens", S)).toBe("ya29.token-value");
    expect(seal("x", "cloud-tokens", S)).not.toBe(seal("x", "cloud-tokens", S)); // random IV
  });
  it("rejects tampering, another key or another purpose", () => {
    const c = seal("secret", "cloud-tokens", S);
    const parts = c.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(open(parts.join("."), "cloud-tokens", S)).toBeNull();
    expect(open(c, "cloud-tokens", "other-secret")).toBeNull();
    expect(open(c, "other", S)).toBeNull();
    expect(open("plain-legacy-token", "cloud-tokens", S)).toBeNull();
  });
});
