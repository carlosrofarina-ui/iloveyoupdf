import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { PDFDocument } from "pdf-lib";

// Integration test against a real Postgres: TEST_DATABASE_URL=postgres://… npx vitest run tests/erase-db.test.ts
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("delete my account (Postgres)", () => {
  let dir: string;
  let m: {
    db: typeof import("@/lib/db");
    users: typeof import("@/lib/account/users");
    history: typeof import("@/lib/account/history");
    sign: typeof import("@/lib/account/signreq");
    ops: typeof import("@/lib/account/operations");
    erase: typeof import("@/lib/account/erase");
    orm: typeof import("drizzle-orm");
    email: typeof import("@/lib/account/email");
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "ilyp-erase-"));
    process.env.DATA_DIR = dir;
    process.env.DATABASE_URL = url;
    m = {
      db: await import("@/lib/db"),
      users: await import("@/lib/account/users"),
      history: await import("@/lib/account/history"),
      sign: await import("@/lib/account/signreq"),
      ops: await import("@/lib/account/operations"),
      erase: await import("@/lib/account/erase"),
      orm: await import("drizzle-orm"),
      email: await import("@/lib/account/email"),
    };
    await m.db.migrateDb(path.resolve(__dirname, "../drizzle"));
  });

  afterAll(async () => {
    await m?.db.closeDb();
    rmSync(dir, { recursive: true, force: true });
  });

  it("needs the password, then deletes the user, files, sign requests and history, sparing others", async () => {
    const sfx = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const a = await m.users.registerUser({ email: `erase-a-${sfx}@example.com`, password: "senha1234" });
    const b = await m.users.registerUser({ email: `erase-b-${sfx}@example.com`, password: "senha1234" });
    if ("error" in a || "error" in b) throw new Error("register failed");
    const doc = await PDFDocument.create();
    doc.addPage();
    const pdf = await doc.save();
    const fa = await m.history.saveFile(a.id, { name: "a.pdf", mime: "application/pdf", bytes: pdf });
    const fb = await m.history.saveFile(b.id, { name: "b.pdf", mime: "application/pdf", bytes: pdf });
    const req = await m.sign.createRequest(a.id, { fileName: "c.pdf", pdf, fields: [{ page: 0, x: 0.1, y: 0.1, w: 0.3, h: 0.1 }], days: 7 });
    if ("error" in req) throw new Error("sign request failed");
    await m.ops.recordOperation(a.id, { tool: "compress-pdf", fileNames: ["a.pdf"], status: "ok" });

    expect(await m.erase.checkErase(a.id, { password: "errada123" })).toBe("wrong_password");
    expect(await m.erase.checkErase(a.id, {})).toBe("wrong_password");
    expect(await m.erase.checkErase(a.id, { password: "senha1234" })).toBeNull();

    const aDir = path.join(dir, "history", a.id);
    const signDir = path.join(dir, "sign", req.request.id);
    expect(existsSync(aDir)).toBe(true);
    expect(existsSync(signDir)).toBe(true);
    await m.erase.eraseAccount(a.id);

    const { eq } = m.orm, s = m.db.schema, db = m.db.db();
    expect(await db.select().from(s.users).where(eq(s.users.id, a.id))).toEqual([]);
    expect(await db.select().from(s.files).where(eq(s.files.userId, a.id))).toEqual([]);
    expect(await db.select().from(s.signRequests).where(eq(s.signRequests.ownerId, a.id))).toEqual([]);
    expect(await db.select().from(s.operations).where(eq(s.operations.userId, a.id))).toEqual([]);
    expect(existsSync(aDir)).toBe(false);
    expect(existsSync(signDir)).toBe(false);
    // the other user is untouched
    expect((await m.history.getFile(b.id, fb.file!.id))?.file.name).toBe("b.pdf");
    expect(fa.file).toBeTruthy();
  });

  it("Google-only accounts confirm with their e-mail", async () => {
    const email = `erase-g-${Date.now()}@example.com`;
    const [u] = await m.db.db().insert(m.db.schema.users).values({ email }).returning();
    expect(await m.erase.checkErase(u.id, { confirm: "other@example.com" })).toBe("confirm_mismatch");
    expect(await m.erase.checkErase(u.id, { confirm: ` ${email.toUpperCase()} ` })).toBeNull();
    expect(await m.erase.checkErase("00000000-0000-0000-0000-000000000000", { confirm: email })).toBe("not_found");
  });

  it("sessions issued before a password reset, or for a deleted account, stop working", async () => {
    const r = await m.users.registerUser({ email: `sess-${Date.now()}@example.com`, password: "senha1234" });
    if ("error" in r) throw new Error("register failed");
    const before = Math.floor(Date.now() / 1000) - 5;
    expect(await m.email.sessionStillValid(r.id, before)).toBe(true);
    const token = await m.email.issueToken(r.id, "reset", 3600_000);
    expect(await m.email.resetPassword(token, "nova-senha-99")).toBe("ok");
    expect(await m.email.sessionStillValid(r.id, before)).toBe(false);
    expect(await m.email.sessionStillValid(r.id, Math.floor(Date.now() / 1000) + 1)).toBe(true);
    await m.erase.eraseAccount(r.id);
    expect(await m.email.sessionStillValid(r.id, Math.floor(Date.now() / 1000) + 1)).toBe(false);
  });
});
