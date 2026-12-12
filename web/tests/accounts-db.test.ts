import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync, utimesSync, readFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { createHash } from "crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";

// Integration tests against a real Postgres: TEST_DATABASE_URL=postgres://… npx vitest run tests/accounts-db.test.ts
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

async function pdfWith(text: string) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([595, 842]).drawText(text, { x: 50, y: 700, size: 14, font });
  return doc.save();
}
// 1×1 transparent PNG
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));

d("accounts (Postgres)", () => {
  let dir: string;
  let mods: {
    db: typeof import("@/lib/db");
    users: typeof import("@/lib/account/users");
    history: typeof import("@/lib/account/history");
    sign: typeof import("@/lib/account/signreq");
  };
  let alice: string, bob: string;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "ilyp-data-"));
    process.env.DATA_DIR = dir;
    process.env.DATABASE_URL = url;
    process.env.HISTORY_QUOTA_MB = "1";
    mods = {
      db: await import("@/lib/db"),
      users: await import("@/lib/account/users"),
      history: await import("@/lib/account/history"),
      sign: await import("@/lib/account/signreq"),
    };
    await mods.db.migrateDb(path.resolve(__dirname, "../drizzle"));
    const sfx = Date.now();
    const a = await mods.users.registerUser({ name: "Alice", email: `Alice+${sfx}@Example.com`, password: "senha1234" });
    const b = await mods.users.registerUser({ email: `bob+${sfx}@example.com`, password: "senha1234" });
    if ("error" in a || "error" in b) throw new Error("register failed");
    alice = a.id; bob = b.id;
  });

  afterAll(async () => {
    await mods?.db.closeDb();
    rmSync(dir, { recursive: true, force: true });
  });

  it("registers once per e-mail (case-insensitive) and checks the password", async () => {
    const [row] = await mods.db.db().select().from(mods.db.schema.users).where((await import("drizzle-orm")).eq(mods.db.schema.users.id, alice));
    expect(row.email).toMatch(/^alice\+\d+@example\.com$/);
    expect(row.passwordHash).not.toContain("senha1234");
    expect(await mods.users.registerUser({ email: row.email.toUpperCase(), password: "outra1234" })).toEqual({ error: "email_taken" });
    expect(await mods.users.registerUser({ email: "x@y.z", password: "fraca" })).toEqual({ error: "weak_password" });
    expect(await mods.users.checkCredentials(row.email, "senha1234")).toMatchObject({ id: alice });
    expect(await mods.users.checkCredentials(row.email, "errada123")).toBeNull();
    expect(await mods.users.checkCredentials("ninguem@example.com", "senha1234")).toBeNull();
  });

  it("saves to history, searches by name and by extracted text, and isolates users", async () => {
    const h = mods.history;
    const folder = await h.createFolder(alice, "Contratos");
    const saved = await h.saveFile(alice, { name: "contrato.pdf", mime: "application/pdf", bytes: await pdfWith("Clausula de confidencialidade xyzzy"), tool: "ocr-pdf", folderId: folder!.id });
    expect(saved.error).toBeUndefined();
    await h.saveFile(alice, { name: "notas.txt", mime: "text/plain", bytes: new TextEncoder().encode("lista de compras") });
    expect((await h.listFiles(alice, { q: "xyzzy" })).map((f) => f.name)).toEqual(["contrato.pdf"]);
    expect((await h.listFiles(alice, { q: "xyzzy" }))[0].snippet).toContain("xyzzy");
    expect((await h.listFiles(alice, { q: "NOTAS" })).map((f) => f.name)).toEqual(["notas.txt"]);
    expect((await h.listFiles(alice, { folder: folder!.id })).map((f) => f.name)).toEqual(["contrato.pdf"]);
    expect((await h.listFiles(alice, { folder: "none" })).map((f) => f.name)).toEqual(["notas.txt"]);
    expect(await h.listFiles(bob, { q: "xyzzy" })).toEqual([]);
    expect(await h.getFile(bob, saved.file!.id)).toBeNull();
    expect(await h.deleteFile(bob, saved.file!.id)).toBe(false);
    const got = await h.getFile(alice, saved.file!.id);
    expect(Buffer.from(got!.bytes).subarray(0, 5).toString()).toBe("%PDF-");
    // folders of another user can't be used
    expect((await h.saveFile(bob, { name: "a.txt", mime: "text/plain", bytes: new Uint8Array([65]), folderId: folder!.id })).error).toBe("not_found");
  });

  it("deletes a file from the database and the disk", async () => {
    const h = mods.history;
    const s = await h.saveFile(alice, { name: "apagar.txt", mime: "text/plain", bytes: new TextEncoder().encode("tchau") });
    const p = path.join(dir, "history", alice, s.file!.id);
    expect(existsSync(p)).toBe(true);
    expect(await h.deleteFile(alice, s.file!.id)).toBe(true);
    expect(existsSync(p)).toBe(false);
    expect(await h.listFiles(alice, { q: "apagar" })).toEqual([]);
  });

  it("enforces the per-user quota", async () => {
    const h = mods.history;
    const before = await h.usage(alice);
    const big = new Uint8Array(1024 * 1024 - before + 1);
    expect((await h.saveFile(alice, { name: "grande.bin", mime: "application/octet-stream", bytes: big })).error).toBe("quota_exceeded");
    expect((await h.saveFile(bob, { name: "ok.bin", mime: "application/octet-stream", bytes: new Uint8Array(1000) })).error).toBeUndefined();
  });

  it("cleans orphans on disk and records without bytes", async () => {
    const h = mods.history;
    const ghost = path.join(dir, "history", bob, "00000000-0000-4000-8000-000000000000");
    mkdirSync(path.dirname(ghost), { recursive: true });
    writeFileSync(ghost, "x");
    utimesSync(ghost, new Date(0), new Date(0));
    const s = await h.saveFile(bob, { name: "sumiu.txt", mime: "text/plain", bytes: new Uint8Array([66]) });
    rmSync(path.join(dir, "history", bob, s.file!.id));
    const res = await h.cleanupOrphans(-1000);
    expect(res.files).toBeGreaterThanOrEqual(1);
    expect(res.records).toBeGreaterThanOrEqual(1);
    expect(existsSync(ghost)).toBe(false);
    expect(await h.getFile(bob, s.file!.id)).toBeNull();
  });

  it("signature request: create, sign once with audit page and hashes, then refuse", async () => {
    const s = mods.sign;
    const original = await pdfWith("Contrato de teste");
    const created = await s.createRequest(alice, { fileName: "contrato.pdf", pdf: original, fields: [{ page: 0, x: 0.1, y: 0.8, w: 0.3, h: 0.08 }], days: 7 });
    if ("error" in created) throw new Error(created.error);
    const r = created.request;
    expect(r.originalSha256).toBe(createHash("sha256").update(original).digest("hex"));
    expect(s.statusOf(r)).toBe("pending");
    expect((await s.byToken(r.token))?.id).toBe(r.id);
    expect(await s.ownedRequest(bob, r.id)).toBeNull();

    expect(await s.signRequest(r.token, { name: " ", png: PNG, ip: "1.2.3.4" })).toEqual({ error: "bad_name" });
    expect(await s.signRequest(r.token, { name: "Maria Silva", png: new Uint8Array([1, 2, 3]), ip: "1.2.3.4" })).toEqual({ error: "bad_signature" });
    expect(await s.signRequest(r.token, { name: "Maria Silva", png: PNG, ip: "1.2.3.4", userAgent: "vitest" })).toEqual({ ok: true, requestId: r.id });
    expect(await s.signRequest(r.token, { name: "Outra", png: PNG, ip: "5.6.7.8" })).toEqual({ error: "already_signed" });

    const after = (await s.ownedRequest(alice, r.id))!;
    expect(after.status).toBe("signed");
    expect(after.signerName).toBe("Maria Silva");
    expect(after.signerIp).toBe("1.2.3.4");
    const signed = new Uint8Array(await s.signedPdf(r.id));
    expect(after.finalSha256).toBe(createHash("sha256").update(signed).digest("hex"));
    const doc = await PDFDocument.load(signed);
    expect(doc.getPageCount()).toBe(2);
    const { extractPdfText } = await import("@/lib/pdftext");
    const text = await extractPdfText(signed);
    expect(text).toContain("Maria Silva");
    expect(text).toContain("1.2.3.4");
    expect(text).toContain(r.originalSha256);
    expect(readFileSync(path.join(dir, "sign", r.id, "original.pdf")).equals(Buffer.from(original))).toBe(true);
  });

  it("signature request: expired links can't be signed; bad fields are rejected", async () => {
    const s = mods.sign;
    const pdf = await pdfWith("x");
    expect(await s.createRequest(alice, { fileName: "a.pdf", pdf, fields: [{ page: 3, x: 0, y: 0, w: 0.2, h: 0.1 }], days: 1 })).toEqual({ error: "bad_fields" });
    expect(await s.createRequest(alice, { fileName: "a.pdf", pdf: new Uint8Array([1, 2]), fields: [], days: 1 })).toEqual({ error: "bad_type" });
    const c = await s.createRequest(alice, { fileName: "a.pdf", pdf, fields: [{ page: 0, x: 0, y: 0, w: 0.2, h: 0.1 }], days: 1 });
    if ("error" in c) throw new Error();
    const { eq } = await import("drizzle-orm");
    await mods.db.db().update(mods.db.schema.signRequests).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(mods.db.schema.signRequests.id, c.request.id));
    expect(await s.signRequest(c.request.token, { name: "Fulano", png: PNG, ip: "1.1.1.1" })).toEqual({ error: "expired" });
    expect(await s.deleteRequest(bob, c.request.id)).toBe(false);
    expect(await s.deleteRequest(alice, c.request.id)).toBe(true);
    expect(existsSync(path.join(dir, "sign", c.request.id))).toBe(false);
  });
});
