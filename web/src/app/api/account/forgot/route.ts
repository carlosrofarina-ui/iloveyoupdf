import { accountsEnabled } from "@/lib/db";
import { jsonError } from "@/lib/account/api";
import { requestReset } from "@/lib/account/email";
import { bodyTooLarge, clientIp, RateLimiter, sameOrigin } from "@/lib/account/security";
import { smtpEnabled } from "@/lib/mail/mailer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const limiter = new RateLimiter(10, 60 * 60_000);

/** POST { email, locale? } → always 200 { ok } (never says whether the account exists). */
export async function POST(req: Request) {
  if (!accountsEnabled() || !smtpEnabled()) return jsonError("mail_disabled", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  const big = bodyTooLarge(req, 64 * 1024);
  if (big) return big;
  const ip = clientIp(req);
  if (!limiter.hit(ip)) return jsonError("rate_limited", 429);
  const body = (await req.json().catch(() => null)) as { email?: unknown; locale?: unknown } | null;
  if (typeof body?.email !== "string") return jsonError("bad_request", 400);
  await requestReset(body.email, { locale: typeof body.locale === "string" ? body.locale : "en", origin: new URL(req.url).origin, ip });
  return Response.json({ ok: true });
}
