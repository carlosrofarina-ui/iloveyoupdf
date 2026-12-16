import { accountsEnabled } from "@/lib/db";
import { jsonError } from "@/lib/account/api";
import { resetPassword } from "@/lib/account/email";
import { bodyTooLarge, clientIp, ipLimiter, sameOrigin } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { token, password } → 200 { ok }; 400 invalid_token (expired/used/unknown) or weak_password. */
export async function POST(req: Request) {
  if (!accountsEnabled()) return jsonError("accounts_disabled", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  const big = bodyTooLarge(req, 64 * 1024);
  if (big) return big;
  if (!ipLimiter.hit(clientIp(req))) return jsonError("rate_limited", 429);
  const body = (await req.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  if (typeof body?.password !== "string") return jsonError("bad_request", 400);
  const r = await resetPassword(body.token, body.password);
  return r === "ok" ? Response.json({ ok: true }) : jsonError(r, 400);
}
