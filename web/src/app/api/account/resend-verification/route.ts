import { withUser, jsonError } from "@/lib/account/api";
import { sendVerification, userById } from "@/lib/account/email";
import { clientIp } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { locale? } → sends a new confirmation link to the signed-in user (rate limited). */
export const POST = withUser(async (uid, req) => {
  const u = await userById(uid);
  if (!u) return jsonError("unauthorized", 401);
  if (u.emailVerified) return Response.json({ ok: true, verify: "already" });
  const body = (await req.json().catch(() => null)) as { locale?: unknown } | null;
  const r = await sendVerification(u, { locale: typeof body?.locale === "string" ? body.locale : "en", origin: new URL(req.url).origin, ip: clientIp(req) });
  if (r === "off") return jsonError("mail_disabled", 404);
  if (r === "rate_limited") return jsonError("rate_limited", 429);
  if (r === "failed") return jsonError("mail_failed", 502);
  return Response.json({ ok: true, verify: r });
});
