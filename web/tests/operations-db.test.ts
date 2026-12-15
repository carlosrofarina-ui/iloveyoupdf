import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { cleanOptions } from "@/lib/account/operations";

describe("operation options", () => {
  it("keeps only the tool's known, non-secret options", () => {
    expect(cleanOptions("protect-pdf", { password: "segredo" })).toEqual({});
    expect(cleanOptions("compress-pdf", { optimizeLevel: "8", evil: "x" })).toEqual({ optimizeLevel: "8" });
    expect(cleanOptions("compress-pdf", { optimizeLevel: "99" })).toEqual({});
    expect(cleanOptions("watermark", { watermarkText: "RASCUNHO", fontSize: 30 })).toEqual({ watermarkText: "RASCUNHO" });
    expect(cleanOptions("nope", {})).toBeNull();
  });
});

// Integration tests against a real Postgres: TEST_DATABASE_URL=postgres://… npx vitest run tests/operations-db.test.ts
const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

const session = vi.hoisted(() => ({ uid: null as string | null }));
vi.mock("@/auth", () => ({ currentUserId: async () => session.uid }));

d("operation history (Postgres)", () => {
  let dir: string;
  let mods: {
    db: typeof import("@/lib/db");
    users: typeof import("@/lib/account/users");
    history: typeof import("@/lib/account/history");
    ops: typeof import("@/lib/account/operations");
    route: typeof import("@/app/api/operations/route");
    item: typeof import("@/app/api/operations/[id]/route");
  };
  let alice: string, bob: string;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "ilyp-ops-"));
    process.env.DATA_DIR = dir;
    process.env.DATABASE_URL = url;
    mods = {
      db: await import("@/lib/db"),
      users: await import("@/lib/account/users"),
      history: await import("@/lib/account/history"),
      ops: await import("@/lib/account/operations"),
      route: await import("@/app/api/operations/route"),
      item: await import("@/app/api/operations/[id]/route"),
    };
    await mods.db.migrateDb(path.resolve(__dirname, "../drizzle"));
    const sfx = Date.now();
    const a = await mods.users.registerUser({ email: `ops-a+${sfx}@example.com`, password: "senha1234" });
    const b = await mods.users.registerUser({ email: `ops-b+${sfx}@example.com`, password: "senha1234" });
    if ("error" in a || "error" in b) throw new Error("register failed");
    alice = a.id; bob = b.id;
  });

  afterAll(async () => {
    await mods?.db.closeDb();
    rmSync(dir, { recursive: true, force: true });
  });

  it("records operations without passwords and pages newest first", async () => {
    const first = await mods.ops.recordOperation(alice, { tool: "protect-pdf", fileNames: ["a.pdf"], options: { password: "x" }, inputSize: 10, outputSize: 12 });
    expect(first).toMatchObject({ tool: "protect-pdf", options: {}, status: "succeeded", inputSize: 10 });
    for (let i = 0; i < 22; i++) await mods.ops.recordOperation(alice, { tool: "compress-pdf", fileNames: [`f${i}.pdf`], options: { optimizeLevel: "8" } });
    expect(await mods.ops.recordOperation(alice, { tool: "compress-pdf", fileNames: [] })).toBeNull();
    const p1 = await mods.ops.listOperations(alice, 1);
    expect(p1).toMatchObject({ total: 23, pages: 2, page: 1 });
    expect(p1.items).toHaveLength(20);
    expect(p1.items[0].fileNames).toEqual(["f21.pdf"]);
    const p2 = await mods.ops.listOperations(alice, 2);
    expect(p2.items.at(-1)!.tool).toBe("protect-pdf");
    expect((await mods.ops.listOperations(bob)).total).toBe(0);
  });

  it("links a saved file, and only the owner's", async () => {
    const op = (await mods.ops.listOperations(alice)).items[0];
    const saved = await mods.history.saveFile(alice, { name: "r.txt", mime: "text/plain", bytes: new TextEncoder().encode("oi") });
    const bobs = await mods.history.saveFile(bob, { name: "b.txt", mime: "text/plain", bytes: new TextEncoder().encode("oi") });
    expect(await mods.ops.linkFile(alice, op.id, bobs.file!.id)).toBe(false);
    expect(await mods.ops.linkFile(bob, op.id, bobs.file!.id)).toBe(false);
    expect(await mods.ops.linkFile(alice, op.id, saved.file!.id)).toBe(true);
    expect((await mods.ops.getOperation(alice, op.id))!.fileId).toBe(saved.file!.id);
    // deleting the file keeps the operation, unlinked
    await mods.history.deleteFile(alice, saved.file!.id);
    expect((await mods.ops.getOperation(alice, op.id))!.fileId).toBeNull();
  });

  it("serves the routes to the owner only", async () => {
    const req = (u: string, init: RequestInit = {}) =>
      new Request(`http://localhost${u}`, { ...init, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...init.headers } });
    session.uid = null;
    expect((await mods.route.GET(req("/api/operations"))).status).toBe(401);
    session.uid = bob;
    const created = await mods.route.POST(req("/api/operations", { method: "POST", body: JSON.stringify({ tool: "rotate-pdf", fileNames: ["x.pdf"], options: { angle: "180" }, status: "partial" }) }));
    expect(created.status).toBe(201);
    const { operation } = await created.json();
    expect(operation).toMatchObject({ status: "partial", options: { angle: "180" } });
    expect((await mods.route.POST(req("/api/operations", { method: "POST", body: "{}" }))).status).toBe(400);
    const ctx = { params: Promise.resolve({ id: operation.id }) };
    session.uid = alice;
    expect((await mods.item.GET(req(`/api/operations/${operation.id}`), ctx)).status).toBe(404);
    expect((await mods.item.DELETE(req(`/api/operations/${operation.id}`, { method: "DELETE" }), ctx)).status).toBe(404);
    session.uid = bob;
    const got = await mods.item.GET(req(`/api/operations/${operation.id}`), { params: Promise.resolve({ id: operation.id }) });
    expect((await got.json()).operation.tool).toBe("rotate-pdf");
    const page = await (await mods.route.GET(req("/api/operations?page=1"))).json();
    expect(page).toMatchObject({ total: 1, retentionDays: 90 });
    expect((await mods.item.DELETE(req(`/api/operations/${operation.id}`, { method: "DELETE" }), { params: Promise.resolve({ id: operation.id }) })).status).toBe(204);
    session.uid = alice;
    expect(await (await mods.route.DELETE(req("/api/operations", { method: "DELETE" }))).json()).toEqual({ deleted: 23 });
    expect((await mods.ops.listOperations(alice)).total).toBe(0);
  });

  it("purges what is older than the retention window", async () => {
    process.env.OPERATIONS_RETENTION_DAYS = "30";
    await mods.ops.recordOperation(alice, { tool: "repair-pdf", fileNames: ["old.pdf"] });
    const later = Date.now() + 31 * 86_400_000;
    await mods.ops.recordOperation(bob, { tool: "repair-pdf", fileNames: ["new.pdf"] });
    expect(await mods.ops.purgeOperations(Date.now())).toBe(0);
    expect(await mods.ops.purgeOperations(later)).toBeGreaterThanOrEqual(2);
    expect((await mods.ops.listOperations(alice)).total).toBe(0);
    delete process.env.OPERATIONS_RETENTION_DAYS;
  });
});
