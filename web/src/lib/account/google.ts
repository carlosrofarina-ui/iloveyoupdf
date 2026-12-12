import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { normEmail } from "./security";

/** Google sign-in only appears when both credentials are set in .env. */
export const googleEnabled = () => Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);

/**
 * Policy for "Continue with Google" (runs before Auth.js links or creates the account):
 * - only e-mails Google marks as verified get in;
 * - a matching account is linked by that e-mail. If that account's e-mail was never confirmed,
 *   its password is dropped (someone may have registered the address first to hijack it) and the
 *   e-mail is marked verified. The real owner can set a password again with "Forgot my password".
 */
export async function googleSignIn(profile: { email?: string | null; email_verified?: unknown } | undefined): Promise<boolean> {
  const email = profile?.email ? normEmail(profile.email) : "";
  if (!email || profile?.email_verified !== true) return false;
  const [u] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (u && !u.emailVerified) {
    await db().update(schema.users).set({ emailVerified: new Date(), passwordHash: null }).where(eq(schema.users.id, u.id));
  }
  return true;
}

export async function markVerified(userId: string) {
  await db().update(schema.users).set({ emailVerified: new Date() }).where(eq(schema.users.id, userId));
}
