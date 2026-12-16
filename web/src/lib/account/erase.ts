import path from "path";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { disconnect, isProvider } from "./cloud";
import { dataDir, removeDir } from "./storage";
import { verifyPassword, normEmail } from "./security";

export type EraseError = "not_found" | "confirm_mismatch" | "wrong_password";

/**
 * "Excluir minha conta" (LGPD art. 18, VI): the account and everything tied to it.
 * Accounts with a password must give it; Google-only accounts type their e-mail instead.
 */
export async function checkErase(userId: string, input: { password?: unknown; confirm?: unknown }): Promise<EraseError | null> {
  const [u] = await db().select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!u) return "not_found";
  if (u.passwordHash) {
    if (typeof input.password !== "string" || !(await verifyPassword(input.password, u.passwordHash))) return "wrong_password";
    return null;
  }
  return typeof input.confirm === "string" && normEmail(input.confirm) === u.email ? null : "confirm_mismatch";
}

/**
 * Revokes Drive/Dropbox tokens at the provider, deletes stored files and sign-request PDFs, then the user
 * row: the database cascades to accounts, folders, files, tokens, sign requests and operations.
 * Daily database backups still hold the rows until they rotate out (PG_BACKUP_KEEP_DAYS).
 */
export async function eraseAccount(userId: string): Promise<void> {
  const tokens = await db().select({ provider: schema.cloudTokens.provider }).from(schema.cloudTokens).where(eq(schema.cloudTokens.userId, userId));
  for (const { provider } of tokens) if (isProvider(provider)) await disconnect(userId, provider).catch(() => {});
  const reqs = await db().select({ id: schema.signRequests.id }).from(schema.signRequests).where(eq(schema.signRequests.ownerId, userId));
  await db().delete(schema.users).where(eq(schema.users.id, userId));
  if (/^[\w-]+$/.test(userId)) await removeDir(path.join(dataDir(), "history", userId));
  for (const r of reqs) if (/^[\w-]+$/.test(r.id)) await removeDir(path.join(dataDir(), "sign", r.id));
}
