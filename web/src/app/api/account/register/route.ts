import { accountsEnabled } from "@/lib/db";
import { registerUser } from "@/lib/account/users";
import { bodyTooLarge, clientIp, sameOrigin, signupLimiter } from "@/lib/account/security";
import { jsonError } from "@/lib/account/api";
import { sendVerification } from "@/lib/account/email";
import { normEmail } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { name?, email, password, locale? } → 201 { ok, verify: "sent"|"off"|… }. The client then signs in with the credentials provider. */
export async function POST(req: Request) {
  if (!accountsEnabled()) return jsonError("accounts_disabled", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  const big = bodyTooLarge(req, 64 * 1024);
  if (big) return big;
  if (!signupLimiter.hit(clientIp(req))) return jsonError("rate_limited", 429);
  let body: { name?: unknown; email?: unknown; password?: unknown; locale?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("bad_request", 400);
  }
  if (typeof body.email !== "string" || typeof body.password !== "string") return jsonError("bad_request", 400);
  const res = await registerUser({ name: typeof body.name === "string" ? body.name : undefined, email: body.email, password: body.password });
  if ("error" in res) return jsonError(res.error, res.error === "email_taken" ? 409 : 400);
  // with SMTP: confirmation link (24 h); the account works meanwhile, with a reminder
  const verify = await sendVerification(
    { id: res.id, email: normEmail(body.email), name: typeof body.name === "string" ? body.name.trim().slice(0, 100) : null },
    { locale: typeof body.locale === "string" ? body.locale : "en", origin: new URL(req.url).origin, ip: clientIp(req) },
  );
  return Response.json({ ok: true, verify }, { status: 201 });
}
