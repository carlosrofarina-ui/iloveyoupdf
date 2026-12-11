import { and, desc, eq, ilike, or, sql, isNull, type SQL } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { extractPdfText } from "@/lib/pdftext";
import { dataDir, get, historyPath, listTwoLevels, put, remove } from "./storage";
import path from "path";
import { stat } from "fs/promises";

export const quotaBytes = () => Number(process.env.HISTORY_QUOTA_MB ?? 500) * 1024 * 1024;
export const maxFileBytes = () => Number(process.env.MAX_UPLOAD_MB ?? 100) * 1024 * 1024;

export type HistoryError = "quota_exceeded" | "too_large" | "not_found" | "bad_request";

export async function usage(userId: string): Promise<number> {
  const [r] = await db().select({ total: sql<string>`coalesce(sum(${schema.files.size}), 0)` }).from(schema.files).where(eq(schema.files.userId, userId));
  return Number(r?.total ?? 0);
}

async function ownFolder(userId: string, folderId: string | null | undefined) {
  if (!folderId) return null;
  const [f] = await db().select({ id: schema.folders.id }).from(schema.folders).where(and(eq(schema.folders.id, folderId), eq(schema.folders.userId, userId)));
  return f ? f.id : undefined;
}

/** Text used by search: the PDF text layer, or the file itself for text formats. */
export async function searchableText(bytes: Uint8Array, mime: string, name: string): Promise<string> {
  if (mime === "application/pdf" || /\.pdf$/i.test(name)) return extractPdfText(bytes);
  if (/^text\//.test(mime) || /\.(txt|md|csv)$/i.test(name)) return new TextDecoder().decode(bytes.slice(0, 200_000));
  return "";
}

export async function saveFile(userId: string, input: { name: string; mime: string; bytes: Uint8Array; tool?: string | null; folderId?: string | null }) {
  const size = input.bytes.byteLength;
  if (size > maxFileBytes()) return { error: "too_large" as const };
  const folderId = await ownFolder(userId, input.folderId);
  if (folderId === undefined) return { error: "not_found" as const };
  if ((await usage(userId)) + size > quotaBytes()) return { error: "quota_exceeded" as const };
  const name = input.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "arquivo";
  const content = await searchableText(input.bytes, input.mime, name);
  const [row] = await db().insert(schema.files)
    .values({ userId, name, mime: input.mime || "application/octet-stream", size, tool: input.tool?.slice(0, 50) ?? null, folderId, content })
    .returning();
  try {
    await put(historyPath(userId, row.id), input.bytes);
  } catch (e) {
    await db().delete(schema.files).where(eq(schema.files.id, row.id));
    throw e;
  }
  return { file: publicFile(row), error: undefined };
}

export const publicFile = (f: typeof schema.files.$inferSelect) =>
  ({ id: f.id, name: f.name, mime: f.mime, size: f.size, tool: f.tool, folderId: f.folderId, createdAt: f.createdAt.toISOString() });

/** Lists files, newest first. `q` matches the name or the extracted text; `folder` = id, "none" (root) or undefined (all). */
export async function listFiles(userId: string, opts: { q?: string; folder?: string } = {}) {
  const conds: SQL[] = [eq(schema.files.userId, userId)];
  const q = opts.q?.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
    conds.push(or(ilike(schema.files.name, like), ilike(schema.files.content, like))!);
  }
  if (opts.folder === "none") conds.push(isNull(schema.files.folderId));
  else if (opts.folder) conds.push(eq(schema.files.folderId, opts.folder));
  const rows = await db().select().from(schema.files).where(and(...conds)).orderBy(desc(schema.files.createdAt)).limit(500);
  return rows.map((r) => {
    let snippet: string | null = null;
    if (q && !r.name.toLowerCase().includes(q.toLowerCase())) {
      const i = r.content.toLowerCase().indexOf(q.toLowerCase());
      if (i >= 0) snippet = (i > 40 ? "…" : "") + r.content.slice(Math.max(0, i - 40), i + q.length + 60) + "…";
    }
    return { ...publicFile(r), snippet };
  });
}

export async function getFile(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [f] = await db().select().from(schema.files).where(and(eq(schema.files.id, id), eq(schema.files.userId, userId)));
  if (!f) return null;
  try {
    return { file: f, bytes: await get(historyPath(userId, f.id)) };
  } catch {
    return null;
  }
}

export async function deleteFile(userId: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await db().delete(schema.files).where(and(eq(schema.files.id, id), eq(schema.files.userId, userId))).returning({ id: schema.files.id });
  if (!rows.length) return false;
  await remove(historyPath(userId, id));
  return true;
}

export async function updateFile(userId: string, id: string, patch: { name?: string; folderId?: string | null }) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const set: Partial<typeof schema.files.$inferInsert> = {};
  if (typeof patch.name === "string" && patch.name.trim()) set.name = patch.name.trim().slice(0, 200);
  if (patch.folderId !== undefined) {
    const f = await ownFolder(userId, patch.folderId);
    if (f === undefined) return false;
    set.folderId = f;
  }
  if (!Object.keys(set).length) return false;
  const rows = await db().update(schema.files).set(set).where(and(eq(schema.files.id, id), eq(schema.files.userId, userId))).returning({ id: schema.files.id });
  return rows.length > 0;
}

export const listFolders = (userId: string) =>
  db().select({ id: schema.folders.id, name: schema.folders.name }).from(schema.folders).where(eq(schema.folders.userId, userId)).orderBy(schema.folders.name);

export async function createFolder(userId: string, name: string) {
  const n = name.trim().slice(0, 80);
  if (!n) return null;
  const [row] = await db().insert(schema.folders).values({ userId, name: n }).onConflictDoNothing().returning({ id: schema.folders.id, name: schema.folders.name });
  return row ?? null;
}

/** Deletes a folder; its files move to the root. */
export async function deleteFolder(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const rows = await db().delete(schema.folders).where(and(eq(schema.folders.id, id), eq(schema.folders.userId, userId))).returning({ id: schema.folders.id });
  return rows.length > 0;
}

/**
 * Orphan cleanup: files on disk without a row (e.g. a crash mid-save or a deleted user) are removed,
 * and rows whose bytes are gone are dropped. Returns what was removed.
 */
export async function cleanupOrphans(graceMs = 10 * 60_000) {
  // skip anything touched in the last 10 minutes: a save may be in progress
  const cutoff = Date.now() - graceMs;
  const rows = await db().select({ id: schema.files.id, userId: schema.files.userId, createdAt: schema.files.createdAt }).from(schema.files);
  const known = new Set(rows.map((r) => `${r.userId}/${r.id}`));
  const onDisk = await listTwoLevels(path.join(dataDir(), "history"));
  const diskSet = new Set(onDisk.map(([u, f]) => `${u}/${f}`));
  let files = 0, records = 0;
  for (const [u, f] of onDisk) {
    const p = path.join(dataDir(), "history", u, f);
    if (!known.has(`${u}/${f}`) && (await stat(p)).mtimeMs < cutoff) { await remove(p); files++; }
  }
  for (const r of rows) if (!diskSet.has(`${r.userId}/${r.id}`) && r.createdAt.getTime() < cutoff) { await db().delete(schema.files).where(eq(schema.files.id, r.id)); records++; }
  return { files, records };
}
