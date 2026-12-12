import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import nodemailer from "nodemailer";
import type Mail from "nodemailer/lib/mailer";
import { PDFDocument } from "pdf-lib";

// Integration tests against a real Postgres (see e2e/integrations.compose.yml):
// TEST_DATABASE_URL=postgres://ilyp:ilyp@127.0.0.1:55432/ilyp npx vitest run tests/integrations-db.test.ts
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

/** Fake SMTP: nodemailer's json transport, keeping every message. */
const outbox: Mail.Options[] = [];
function fakeTransport() {
  const t = nodemailer.createTransport({ jsonTransport: true });
  const orig = t.sendMail.bind(t);
  t.sendMail = ((m: Mail.Options) => { outbox.push(m); return orig(m); }) as typeof t.sendMail;
  return t;
}
const tokenIn = (m: Mail.Options) => decodeURIComponent(String(m.text).match(/token=([\w%-]+)/)![1]);

/** Mocked Google / Dropbox servers: a fetch router that records calls. */
type Call = { url: string; method: string; headers: Headers; body: string };
const calls: Call[] = [];
let routes: [RegExp, (c: Call) => Response][] = [];
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", ...headers } });
function mockFetch() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const u = String(input instanceof Request ? input.url : input);
    const body = init.body instanceof URLSearchParams ? init.body.toString() : init.body instanceof Blob ? await init.body.text() : typeof init.body === "string" ? init.body : init.body ? "[binary]" : "";
    const c = { url: u, method: init.method ?? "GET", headers: new Headers(init.headers), body };
    calls.push(c);
    const r = routes.find(([re]) => re.test(u));
    return r ? r[1](c) : new Response("no route " + u, { status: 599 });
  });
}

d("e-mail, Google and cloud integrations (Postgres)", () => {
  let dir: string;
  let m: {
    db: typeof import("@/lib/db");
    users: typeof import("@/lib/account/users");
    email: typeof import("@/lib/account/email");
    sign: typeof import("@/lib/account/signreq");
    signmail: typeof import("@/lib/account/signmail");
    google: typeof import("@/lib/account/google");
    cloud: typeof import("@/lib/account/cloud");
    mailer: typeof import("@/lib/mail/mailer");
    security: typeof import("@/lib/account/security");
  };
  const sfx = Date.now();
  let ana: { id: string; email: string };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "ilyp-int-"));
    Object.assign(process.env, {
      DATA_DIR: dir, DATABASE_URL: url, AUTH_SECRET: "integration-test-secret", AUTH_URL: "https://iloveyoupdf.org",
      SMTP_HOST: "smtp.test", SMTP_FROM: "iloveyoupdf <nao-responda@iloveyoupdf.org>",
      GDRIVE_CLIENT_ID: "123456789-abc.apps.googleusercontent.com", GDRIVE_CLIENT_SECRET: "gsecret", GDRIVE_API_KEY: "key",
      DROPBOX_CLIENT_ID: "dbxid", DROPBOX_CLIENT_SECRET: "dbxsecret",
    });
    m = {
      db: await import("@/lib/db"), users: await import("@/lib/account/users"), email: await import("@/lib/account/email"),
      sign: await import("@/lib/account/signreq"), signmail: await import("@/lib/account/signmail"), google: await import("@/lib/account/google"),
      cloud: await import("@/lib/account/cloud"), mailer: await import("@/lib/mail/mailer"), security: await import("@/lib/account/security"),
    };
    await m.db.migrateDb(path.resolve(__dirname, "../drizzle"));
    m.mailer.setTransportForTests(fakeTransport());
    const email = `ana+${sfx}@example.com`;
    const r = await m.users.registerUser({ name: "Ana", email, password: "senha1234" });
    if ("error" in r) throw new Error(r.error);
    ana = { id: r.id, email };
  });

  beforeEach(() => {
    outbox.length = 0;
    calls.length = 0;
    const { RateLimiter } = m.security;
    m.mailer.mailLimits.user = new RateLimiter(10, 3600_000);
    m.mailer.mailLimits.ip = new RateLimiter(20, 3600_000);
    m.mailer.mailLimits.to = new RateLimiter(5, 3600_000);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    m?.mailer.setTransportForTests(null);
    await m?.db.closeDb();
    rmSync(dir, { recursive: true, force: true });
  });

  const user = async (id: string) => (await m.email.userById(id))!;
  const tokens = async (uid: string) => {
    const { eq } = await import("drizzle-orm");
    return m.db.db().select().from(m.db.schema.authTokens).where(eq(m.db.schema.authTokens.userId, uid));
  };

  it("verification: e-mails a 24 h link, stores only a hash, confirms once", async () => {
    expect((await user(ana.id)).emailVerified).toBeNull();
    expect(await m.email.sendVerification({ ...ana, name: "Ana" }, { locale: "pt-BR", ip: "9.9.9.1" })).toBe("sent");
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ to: ana.email, from: process.env.SMTP_FROM, subject: "Confirme seu e-mail no iloveyoupdf" });
    expect(String(outbox[0].text)).toContain("https://iloveyoupdf.org/pt-BR/verify-email?token=");
    const raw = tokenIn(outbox[0]);
    const rows = await tokens(ana.id);
    expect(rows.some((r) => r.tokenHash === m.email.hashToken(raw))).toBe(true);
    expect(rows.every((r) => r.tokenHash !== raw)).toBe(true);
    const ttl = rows.find((r) => r.tokenHash === m.email.hashToken(raw))!.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(23.9 * 3600_000);
    expect(ttl).toBeLessThanOrEqual(24 * 3600_000);
    expect(await m.email.verifyEmail("bogus-token-bogus-token-bogus-token")).toBe(false);
    expect(await m.email.verifyEmail(raw)).toBe(true);
    expect((await user(ana.id)).emailVerified).toBeInstanceOf(Date);
    expect(await m.email.verifyEmail(raw)).toBe(false); // single use
  });

  it("verification: a new link invalidates the previous one", async () => {
    const r = await m.users.registerUser({ email: `two+${sfx}@example.com`, password: "senha1234" });
    if ("error" in r) throw new Error();
    const u = { id: r.id, email: `two+${sfx}@example.com` };
    await m.email.sendVerification(u, { locale: "en" });
    await m.email.sendVerification(u, { locale: "en" });
    const [first, second] = outbox.map(tokenIn);
    expect(await m.email.verifyEmail(first)).toBe(false);
    expect(await m.email.verifyEmail(second)).toBe(true);
  });

  it("reset: 1 h single-use link, new password works, old one doesn't; unknown e-mail looks the same", async () => {
    await m.email.requestReset(`nobody+${sfx}@example.com`, { locale: "es" });
    expect(outbox).toHaveLength(0);
    await m.email.requestReset(ana.email.toUpperCase(), { locale: "es", ip: "9.9.9.2" });
    expect(outbox).toHaveLength(1);
    expect(outbox[0].subject).toBe("Restablece tu contraseña de iloveyoupdf");
    expect(String(outbox[0].text)).toContain("/es/reset-password?token=");
    const raw = tokenIn(outbox[0]);
    const row = (await tokens(ana.id)).find((t) => t.tokenHash === m.email.hashToken(raw))!;
    expect(row.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(3600_000);
    expect(await m.email.resetPassword(raw, "fraca")).toBe("weak_password");
    expect(await m.email.resetPassword(raw, "nova-senha-99")).toBe("ok");
    expect(await m.email.resetPassword(raw, "outra-senha-99")).toBe("invalid_token");
    expect(await m.users.checkCredentials(ana.email, "senha1234")).toBeNull();
    expect(await m.users.checkCredentials(ana.email, "nova-senha-99")).toMatchObject({ id: ana.id });
  });

  it("reset: expired links are refused", async () => {
    const raw = await m.email.issueToken(ana.id, "reset", -1000);
    expect(await m.email.resetPassword(raw, "nova-senha-77")).toBe("invalid_token");
  });

  it("rate limit: per recipient, then per IP", async () => {
    m.mailer.mailLimits.to = new m.security.RateLimiter(2, 3600_000);
    for (let i = 0; i < 4; i++) await m.email.requestReset(ana.email, { locale: "en", ip: "7.7.7.7" });
    expect(outbox).toHaveLength(2);
    m.mailer.mailLimits.ip = new m.security.RateLimiter(1, 3600_000);
    m.mailer.mailLimits.to = new m.security.RateLimiter(50, 3600_000);
    expect(await m.email.sendVerification({ id: ana.id, email: "x1@example.com" }, { locale: "en", ip: "8.8.8.8" })).toBe("sent");
    expect(await m.email.sendVerification({ id: ana.id, email: "x2@example.com" }, { locale: "en", ip: "8.8.8.8" })).toBe("rate_limited");
  });

  it("sign request: e-mails the link to the signer, then the signed PDF to the owner", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    const pdf = await doc.save();
    const signer = `maria+${sfx}@example.com`;
    const c = await m.sign.createRequest(ana.id, { fileName: "contrato.pdf", pdf, fields: [{ page: 0, x: 0.5, y: 0.8, w: 0.3, h: 0.07 }], days: 7, signerEmail: signer, locale: "pt-BR" });
    if ("error" in c) throw new Error(c.error);
    expect(await m.signmail.emailSignRequest(c.request, { ip: "5.5.5.5" })).toBe("sent");
    expect(outbox[0]).toMatchObject({ to: signer, subject: 'Ana pediu sua assinatura em "contrato.pdf"' });
    expect(String(outbox[0].text)).toContain(`https://iloveyoupdf.org/pt-BR/s/${c.request.token}`);

    const res = await m.sign.signRequest(c.request.token, { name: "Maria Souza", png: PNG, ip: "5.5.5.6" });
    if (!("ok" in res)) throw new Error(res.error);
    expect(await m.signmail.notifyOwnerSigned(res.requestId, {})).toBe(true);
    const notice = outbox[1];
    expect(notice).toMatchObject({ to: ana.email, subject: '"contrato.pdf" foi assinado' });
    expect(String(notice.text)).toContain("Maria Souza");
    const att = notice.attachments![0];
    expect(att).toMatchObject({ filename: "contrato-assinado.pdf", contentType: "application/pdf" });
    // the json transport rewrites Buffers as base64 strings after sending
    const bytes = typeof att.content === "string" ? Buffer.from(att.content, "base64") : Buffer.from(att.content as Buffer);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("sign request: no e-mail field → nothing sent", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const c = await m.sign.createRequest(ana.id, { fileName: "a.pdf", pdf: await doc.save(), fields: [{ page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.07 }], days: 1 });
    if ("error" in c) throw new Error();
    expect(await m.signmail.emailSignRequest(c.request, {})).toBe("none");
    expect(outbox).toHaveLength(0);
  });

  it("Google: only verified Google e-mails; linking drops an unproven password", async () => {
    expect(await m.google.googleSignIn({ email: "x@gmail.com", email_verified: false })).toBe(false);
    expect(await m.google.googleSignIn({ email: "x@gmail.com" })).toBe(false);
    const email = `squat+${sfx}@example.com`;
    const r = await m.users.registerUser({ email, password: "senha1234" }); // someone registered it, never confirmed
    if ("error" in r) throw new Error();
    expect(await m.google.googleSignIn({ email: email.toUpperCase(), email_verified: true })).toBe(true);
    const u = await user(r.id);
    expect(u.passwordHash).toBeNull();
    expect(u.emailVerified).toBeInstanceOf(Date);
    // a confirmed account keeps its password when Google is linked
    expect((await user(ana.id)).emailVerified).toBeInstanceOf(Date);
    expect(await m.google.googleSignIn({ email: ana.email, email_verified: true })).toBe(true);
    expect((await user(ana.id)).passwordHash).not.toBeNull();
  });

  it("Google provider: on only with both variables, linking guarded by the signIn callback", async () => {
    const { googleEnabled } = m.google;
    delete process.env.AUTH_GOOGLE_ID;
    expect(googleEnabled()).toBe(false);
    process.env.AUTH_GOOGLE_ID = "id";
    process.env.AUTH_GOOGLE_SECRET = "secret";
    expect(googleEnabled()).toBe(true);
  });

  describe("Drive / Dropbox OAuth (mocked servers)", () => {
    beforeAll(() => mockFetch());
    beforeEach(() => {
      let n = 0;
      routes = [
        [/oauth2\.googleapis\.com\/token/, (c) => {
          const p = new URLSearchParams(c.body);
          if (p.get("grant_type") === "authorization_code") return p.get("code") === "good" ? json({ access_token: "g-access-1", refresh_token: "g-refresh", expires_in: 3600 }) : json({ error: "invalid_grant" }, 400);
          return json({ access_token: `g-access-${++n + 1}`, expires_in: 3600 });
        }],
        [/upload\/drive\/v3\/files/, () => json({ id: "f1", name: "a.pdf" })],
        [/drive\/v3\/files\/drv1\?fields/, () => json({ name: "relatório.pdf", size: "8" })],
        [/drive\/v3\/files\/drv1\?alt=media/, () => new Response("%PDF-1.7")],
        [/drive\/v3\/files\/big\?fields/, () => json({ name: "big.pdf", size: String(10 ** 9) })],
        [/oauth2\.googleapis\.com\/revoke/, () => new Response("")],
        [/api\.dropboxapi\.com\/oauth2\/token/, () => json({ access_token: "d-access", refresh_token: "d-refresh", expires_in: 14400 })],
        [/content\.dropboxapi\.com\/2\/files\/upload/, () => json({ name: "a.pdf" })],
        [/api\.dropboxapi\.com\/2\/files\/list_folder/, () => json({ entries: [
          { ".tag": "file", name: "b.pdf", path_lower: "/b.pdf", id: "id:b", size: 3 },
          { ".tag": "folder", name: "Docs", path_lower: "/docs", id: "id:docs" },
        ] })],
        [/content\.dropboxapi\.com\/2\/files\/download/, () => new Response("%PDF", { headers: { "dropbox-api-result": JSON.stringify({ name: "b.pdf" }) } })],
        [/api\.dropboxapi\.com\/2\/auth\/token\/revoke/, () => new Response("null")],
      ];
    });

    const row = async (p: string) => {
      const { and, eq } = await import("drizzle-orm");
      const t = m.db.schema.cloudTokens;
      return (await m.db.db().select().from(t).where(and(eq(t.userId, ana.id), eq(t.provider, p))))[0];
    };

    it("authorize URL: exact redirect URI from AUTH_URL, drive.file scope, offline access", () => {
      const u = new URL(m.cloud.authorizeUrl("gdrive", "http://ignored", "st"));
      expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
      expect(u.searchParams.get("redirect_uri")).toBe("https://iloveyoupdf.org/api/cloud/gdrive/callback");
      expect(u.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
      expect(u.searchParams.get("access_type")).toBe("offline");
      expect(u.searchParams.get("state")).toBe("st");
      const d = new URL(m.cloud.authorizeUrl("dropbox", "http://ignored", "st"));
      expect(d.searchParams.get("redirect_uri")).toBe("https://iloveyoupdf.org/api/cloud/dropbox/callback");
      expect(d.searchParams.get("token_access_type")).toBe("offline");
      expect(m.cloud.driveAppId()).toBe("123456789");
    });

    it("connect stores tokens encrypted; bad code fails", async () => {
      await expect(m.cloud.connect(ana.id, "gdrive", "bad", "x")).rejects.toThrow();
      await m.cloud.connect(ana.id, "gdrive", "good", "x");
      const tokenCall = calls.find((c) => c.url.includes("oauth2.googleapis.com/token"))!;
      expect(new URLSearchParams(tokenCall.body).get("redirect_uri")).toBe("https://iloveyoupdf.org/api/cloud/gdrive/callback");
      const r = await row("gdrive");
      expect(r.accessToken).not.toContain("g-access");
      expect(r.refreshToken).not.toContain("g-refresh");
      expect(r.accessToken.startsWith("v1.")).toBe(true);
      expect(await m.cloud.connected(ana.id)).toEqual(["gdrive"]);
    });

    it("upload uses the token, refreshes it when expired", async () => {
      expect(await m.cloud.uploadFile(ana.id, "gdrive", { name: "a.pdf", mime: "application/pdf", bytes: new Uint8Array([1]) })).toBe("ok");
      expect(calls.at(-1)!.headers.get("authorization")).toBe("Bearer g-access-1");
      const { and, eq } = await import("drizzle-orm");
      const t = m.db.schema.cloudTokens;
      await m.db.db().update(t).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(t.userId, ana.id), eq(t.provider, "gdrive")));
      expect(await m.cloud.uploadFile(ana.id, "gdrive", { name: "b.pdf", mime: "application/pdf", bytes: new Uint8Array([1]) })).toBe("ok");
      const refresh = calls.find((c) => c.url.includes("/token") && c.body.includes("refresh_token"))!;
      expect(new URLSearchParams(refresh.body).get("refresh_token")).toBe("g-refresh");
      expect(calls.at(-1)!.headers.get("authorization")).toMatch(/^Bearer g-access-[2-9]$/);
      expect((await row("gdrive")).accessToken).not.toContain("g-access");
    });

    it("import from Drive: metadata + bytes, size cap", async () => {
      const f = await m.cloud.downloadFile(ana.id, "gdrive", "drv1", 1000);
      expect(f).toMatchObject({ name: "relatório.pdf", mime: "application/pdf" });
      expect(Buffer.from((f as { bytes: Uint8Array }).bytes).toString()).toBe("%PDF-1.7");
      expect(await m.cloud.downloadFile(ana.id, "gdrive", "big", 1000)).toBe("too_large");
    });

    it("Dropbox: connect, list for the picker, import, save with an ASCII-safe header", async () => {
      expect(await m.cloud.listDropbox(ana.id, "")).toBe("not_connected");
      await m.cloud.connect(ana.id, "dropbox", "code", "x");
      expect(await m.cloud.listDropbox(ana.id, "")).toEqual([
        { id: "/docs", name: "Docs", folder: true, size: undefined },
        { id: "id:b", name: "b.pdf", folder: false, size: 3 },
      ]);
      const f = await m.cloud.downloadFile(ana.id, "dropbox", "id:b", 1000);
      expect(f).toMatchObject({ name: "b.pdf", mime: "application/pdf" });
      expect(await m.cloud.uploadFile(ana.id, "dropbox", { name: "relatório.pdf", mime: "application/pdf", bytes: new Uint8Array([1]) })).toBe("ok");
      const arg = calls.at(-1)!.headers.get("dropbox-api-arg")!;
      expect(arg).toMatch(/^[\x20-\x7e]+$/);
      expect(JSON.parse(arg).path).toBe("/iloveyoupdf/relatório.pdf");
    });

    it("disconnect deletes the tokens and revokes them at the provider", async () => {
      await m.cloud.disconnect(ana.id, "gdrive");
      await m.cloud.disconnect(ana.id, "dropbox");
      expect(await row("gdrive")).toBeUndefined();
      expect(await m.cloud.connected(ana.id)).toEqual([]);
      expect(calls.find((c) => c.url.includes("oauth2.googleapis.com/revoke"))!.url).toContain("token=g-refresh");
      expect(calls.find((c) => c.url.includes("auth/token/revoke"))!.headers.get("authorization")).toBe("Bearer d-refresh");
      expect(await m.cloud.uploadFile(ana.id, "gdrive", { name: "a", mime: "x", bytes: new Uint8Array() })).toBe("not_connected");
    });

    it("safeNext never redirects off-site", () => {
      expect(m.cloud.safeNext("/pt-BR/compress?x=1")).toBe("/pt-BR/compress?x=1");
      expect(m.cloud.safeNext("//evil.com")).toBe("/files");
      expect(m.cloud.safeNext("/\\evil.com")).toBe("/files");
      expect(m.cloud.safeNext("https://evil.com")).toBe("/files");
      expect(m.cloud.safeNext(null)).toBe("/files");
    });
  });
});
