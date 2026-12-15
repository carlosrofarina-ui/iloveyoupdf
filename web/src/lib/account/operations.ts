import { and, count, desc, eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { getTool } from "@/lib/tools";

/** Days an operation stays in the history (OPERATIONS_RETENTION_DAYS, default 90). */
export const retentionDays = () => Math.max(1, Number(process.env.OPERATIONS_RETENTION_DAYS ?? 90) || 90);
export const PAGE_SIZE = 20;

const UUID = /^[0-9a-f-]{36}$/i;
type Status = "succeeded" | "partial" | "failed";

/**
 * Only the tool's own, non-secret options are kept (passwords never are), so "continuar" can refill the form.
 * Returns null when the tool is unknown.
 */
export function cleanOptions(toolId: string, raw: unknown): Record<string, string> | null {
  const tool = getTool(toolId);
  if (!tool) return null;
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, string> = {};
  for (const f of tool.fields) {
    if (f.kind === "password") continue;
    const v = src[f.name];
    if (typeof v !== "string") continue;
    if (f.kind === "select" && !f.choices.includes(v)) continue;
    out[f.name] = v.slice(0, 500);
  }
  return out;
}

export interface NewOperation { tool: string; fileNames: unknown; options?: unknown; inputSize?: unknown; outputSize?: unknown; status?: unknown }

const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

export async function recordOperation(userId: string, input: NewOperation) {
  const options = cleanOptions(input.tool, input.options);
  if (!options) return null;
  const names = (Array.isArray(input.fileNames) ? input.fileNames : [])
    .filter((n): n is string => typeof n === "string" && n.length > 0)
    .slice(0, 50)
    .map((n) => n.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200));
  if (!names.length) return null;
  const status: Status = input.status === "partial" || input.status === "failed" ? input.status : "succeeded";
  const [row] = await db().insert(schema.operations)
    .values({ userId, tool: input.tool, fileNames: names, options, inputSize: size(input.inputSize), outputSize: size(input.outputSize), status })
    .returning();
  return publicOperation(row);
}

export const publicOperation = (o: typeof schema.operations.$inferSelect) => ({
  id: o.id, tool: o.tool, fileNames: o.fileNames, options: o.options, inputSize: o.inputSize, outputSize: o.outputSize,
  status: o.status, fileId: o.fileId, createdAt: o.createdAt.toISOString(),
});
export type PublicOperation = ReturnType<typeof publicOperation>;

/** One page of the history, newest first (older rows are purged, see purgeOperations). */
export async function listOperations(userId: string, page = 1) {
  const p = Math.max(1, Math.floor(page) || 1);
  const where = eq(schema.operations.userId, userId);
  const [rows, [{ total }]] = await Promise.all([
    db().select().from(schema.operations).where(where).orderBy(desc(schema.operations.createdAt), desc(schema.operations.id))
      .limit(PAGE_SIZE).offset((p - 1) * PAGE_SIZE),
    db().select({ total: count() }).from(schema.operations).where(where),
  ]);
  return { items: rows.map(publicOperation), page: p, pageSize: PAGE_SIZE, total: Number(total), pages: Math.max(1, Math.ceil(Number(total) / PAGE_SIZE)) };
}

export async function getOperation(userId: string, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db().select().from(schema.operations).where(and(eq(schema.operations.id, id), eq(schema.operations.userId, userId)));
  return row ? publicOperation(row) : null;
}

export async function deleteOperation(userId: string, id: string) {
  if (!UUID.test(id)) return false;
  const rows = await db().delete(schema.operations).where(and(eq(schema.operations.id, id), eq(schema.operations.userId, userId))).returning({ id: schema.operations.id });
  return rows.length > 0;
}

export async function clearOperations(userId: string) {
  const rows = await db().delete(schema.operations).where(eq(schema.operations.userId, userId)).returning({ id: schema.operations.id });
  return rows.length;
}

/** Links an operation to a file saved in "Meus arquivos" — both must belong to the user. */
export async function linkFile(userId: string, id: string, fileId: string) {
  if (!UUID.test(id) || !UUID.test(fileId)) return false;
  const [f] = await db().select({ id: schema.files.id }).from(schema.files).where(and(eq(schema.files.id, fileId), eq(schema.files.userId, userId)));
  if (!f) return false;
  const rows = await db().update(schema.operations).set({ fileId }).where(and(eq(schema.operations.id, id), eq(schema.operations.userId, userId))).returning({ id: schema.operations.id });
  return rows.length > 0;
}

/** Deletes operations older than the retention window. */
export async function purgeOperations(now = Date.now()) {
  const cutoff = new Date(now - retentionDays() * 86_400_000);
  const rows = await db().delete(schema.operations).where(lt(schema.operations.createdAt, cutoff)).returning({ id: schema.operations.id });
  return rows.length;
}
