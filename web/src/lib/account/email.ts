import { createHash, randomBytes } from "crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { allowMail, sendMail, smtpEnabled } from "@/lib/mail/mailer";
import { renderMail, siteUrl } from "@/lib/mail/templates";
import { hashPassword, normEmail, validEmail, validPassword } from "./security";

export const VERIFY_TTL_MS = 24 * 3600_000;
export const RESET_TTL_MS = 3600_000;
type Kind = "verify" | "reset";

export const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");
const okToken = (raw: unknown): raw is string => typeof raw === "string" && /^[\w-]{30,64}$/.test(raw);

/** New one-time token; the database only keeps its hash. Older unused tokens of the same kind stop working. */
export async function issueToken(userId: string, kind: Kind, ttlMs: number): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await db().update(schema.authTokens).set({ usedAt: new Date() })
    .where(and(eq(schema.authTokens.userId, userId), eq(schema.authTokens.kind, kind), isNull(schema.authTokens.usedAt)));
  await db().insert(schema.authTokens).values({ userId, kind, tokenHash: hashToken(raw), expiresAt: new Date(Date.now() + ttlMs) });
  return raw;
}

/** Marks the token used (atomically: one winner) and returns its user, or null if unknown/expired/used. */
export async function consumeToken(raw: unknown, kind: Kind): Promise<string | null> {
  if (!okToken(raw)) return null;
  const t = schema.authTokens;
  const [row] = await db().update(t).set({ usedAt: new Date() })
    .where(and(eq(t.tokenHash, hashToken(raw)), eq(t.kind, kind), isNull(t.usedAt), gt(t.expiresAt, new Date())))
    .returning({ userId: t.userId });
  return row?.userId ?? null;
}

const link = (origin: string | undefined, locale: string, p: string, token: string) => `${siteUrl(origin)}/${locale}/${p}?token=${encodeURIComponent(token)}`;

export async function sendVerification(user: { id: string; email: string; name?: string | null }, opts: { locale: string; origin?: string; ip?: string }): Promise<"sent" | "off" | "rate_limited" | "failed"> {
  if (!smtpEnabled()) return "off";
  if (!allowMail({ user: user.id, ip: opts.ip, to: user.email })) return "rate_limited";
  const token = await issueToken(user.id, "verify", VERIFY_TTL_MS);
  const m = renderMail("verify", opts.locale, { url: link(opts.origin, opts.locale, "verify-email", token), name: user.name ?? "", origin: opts.origin ?? "" });
  return (await sendMail({ to: user.email, ...m })) ? "sent" : "failed";
}

/** Confirms the e-mail behind a verification link. */
export async function verifyEmail(raw: unknown): Promise<boolean> {
  const uid = await consumeToken(raw, "verify");
  if (!uid) return false;
  await db().update(schema.users).set({ emailVerified: new Date() }).where(eq(schema.users.id, uid));
  return true;
}

export async function userById(id: string) {
  const [u] = await db().select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
  return u ?? null;
}

/**
 * "Esqueci minha senha": always looks the same to the caller (no account enumeration).
 * Works for Google-only accounts too: they get to set a password.
 */
export async function requestReset(emailRaw: string, opts: { locale: string; origin?: string; ip?: string }): Promise<void> {
  if (!smtpEnabled()) return;
  const email = normEmail(emailRaw);
  if (!validEmail(email)) return;
  if (!allowMail({ ip: opts.ip, to: email })) return;
  const [u] = await db().select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!u) return;
  const token = await issueToken(u.id, "reset", RESET_TTL_MS);
  const m = renderMail("reset", opts.locale, { url: link(opts.origin, opts.locale, "reset-password", token), origin: opts.origin ?? "" });
  await sendMail({ to: u.email, ...m });
}

export type ResetResult = "ok" | "invalid_token" | "weak_password";

/** Sets a new password from a reset link (1 h, single use). Reaching the inbox also proves the e-mail. */
export async function resetPassword(raw: unknown, password: string): Promise<ResetResult> {
  if (!validPassword(password)) return "weak_password";
  const uid = await consumeToken(raw, "reset");
  if (!uid) return "invalid_token";
  const passwordHash = await hashPassword(password);
  const u = await userById(uid);
  // signs out every device that had a session (a stolen session does not survive the reset)
  const sessionsValidAfter = new Date(Math.floor(Date.now() / 1000) * 1000);
  await db().update(schema.users).set({ passwordHash, emailVerified: u?.emailVerified ?? new Date(), sessionsValidAfter }).where(eq(schema.users.id, uid));
  return "ok";
}

/**
 * Is a session (JWT issued at `iat`, in seconds) still good? No when the user was deleted or reset the
 * password afterwards. A database error keeps the session (an outage must not sign everyone out).
 */
export async function sessionStillValid(userId: string, iat: number | undefined): Promise<boolean> {
  try {
    const [u] = await db().select({ after: schema.users.sessionsValidAfter }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    if (!u) return false;
    return !u.after || (typeof iat === "number" && iat * 1000 >= u.after.getTime());
  } catch {
    return true;
  }
}
