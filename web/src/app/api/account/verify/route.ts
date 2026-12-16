import { accountsEnabled } from "@/lib/db";
import { jsonError } from "@/lib/account/api";
import { verifyEmail } from "@/lib/account/email";
import { bodyTooLarge, clientIp, ipLimiter, sameOrigin } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { token } → 200 { ok } when the verification link is valid (24 h, single use), else 400 invalid_token. */
export async function POST(req: Request) {
  if (!accountsEnabled()) return jsonError("accounts_disabled", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  const big = bodyTooLarge(req, 64 * 1024);
  if (big) return big;
  if (!ipLimiter.hit(clientIp(req))) return jsonError("rate_limited", 429);
  const body = (await req.json().catch(() => null)) as { token?: unknown } | null;
  return (await verifyEmail(body?.token)) ? Response.json({ ok: true }) : jsonError("invalid_token", 400);
}
