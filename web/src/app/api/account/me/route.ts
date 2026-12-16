import { auth, googleEnabled } from "@/auth";
import { accountsEnabled } from "@/lib/db";
import { userById } from "@/lib/account/email";
import { connected, drivePickerEnabled, enabledProviders } from "@/lib/account/cloud";
import { smtpEnabled } from "@/lib/mail/mailer";
import { jsonError, withUser } from "@/lib/account/api";
import { RateLimiter } from "@/lib/account/security";
import { checkErase, eraseAccount } from "@/lib/account/erase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const off = { enabled: false, google: false, mail: false, user: null, cloud: { enabled: [], connected: [], drivePicker: false } };

/** What the UI needs: accounts on, Google sign-in on, e-mail on, who is signed in (verified?), Drive/Dropbox state. */
export async function GET() {
  if (!accountsEnabled()) return Response.json(off);
  const s = await auth();
  const uid = s?.user?.id;
  const [row, linked] = uid ? await Promise.all([userById(uid).catch(() => null), connected(uid).catch(() => [])]) : [null, []];
  const user = uid && row ? { id: uid, name: row.name ?? null, email: row.email, verified: Boolean(row.emailVerified), hasPassword: Boolean(row.passwordHash) } : null;
  return Response.json(
    { enabled: true, google: googleEnabled(), mail: smtpEnabled(), user, cloud: { enabled: enabledProviders(), connected: linked, drivePicker: drivePickerEnabled() } },
    { headers: { "cache-control": "no-store" } },
  );
}

const eraseLimiter = new RateLimiter(10, 15 * 60_000);

/**
 * DELETE { password } (or { confirm: e-mail } for Google-only accounts) → 204: the account and all its data
 * are deleted. 400 wrong_password / confirm_mismatch. The client then signs out.
 */
export const DELETE = withUser(async (uid, req) => {
  if (!eraseLimiter.hit(uid)) return jsonError("rate_limited", 429);
  const body = (await req.json().catch(() => null)) as { password?: unknown; confirm?: unknown } | null;
  const err = await checkErase(uid, body ?? {});
  if (err) return jsonError(err, err === "not_found" ? 404 : 400);
  await eraseAccount(uid);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
