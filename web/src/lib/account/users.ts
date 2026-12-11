import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { hashPassword, normEmail, validEmail, validPassword, verifyPassword } from "./security";

export type RegisterError = "invalid_email" | "weak_password" | "email_taken";

export async function registerUser(input: { name?: string; email: string; password: string }): Promise<{ id: string } | { error: RegisterError }> {
  const email = normEmail(input.email);
  if (!validEmail(email)) return { error: "invalid_email" };
  if (!validPassword(input.password)) return { error: "weak_password" };
  const name = (input.name ?? "").trim().slice(0, 100) || null;
  const passwordHash = await hashPassword(input.password);
  const rows = await db().insert(schema.users).values({ email, name, passwordHash }).onConflictDoNothing().returning({ id: schema.users.id });
  return rows[0] ?? { error: "email_taken" };
}

// comparing against a throwaway hash keeps "unknown e-mail" as slow as "wrong password"
let dummy: Promise<string> | null = null;

/** Returns the user when e-mail + password match, otherwise null. */
export async function checkCredentials(emailRaw: string, password: string) {
  const email = normEmail(emailRaw);
  const [u] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const ok = await verifyPassword(password, u?.passwordHash ?? (await (dummy ??= hashPassword(crypto.randomUUID()))));
  return ok && u?.passwordHash ? { id: u.id, email: u.email, name: u.name } : null;
}
