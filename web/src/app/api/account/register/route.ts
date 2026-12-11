import { accountsEnabled } from "@/lib/db";
import { registerUser } from "@/lib/account/users";
import { clientIp, sameOrigin, signupLimiter } from "@/lib/account/security";
import { jsonError } from "@/lib/account/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { name?, email, password } → 201 { ok }. The client then signs in with the credentials provider. */
export async function POST(req: Request) {
  if (!accountsEnabled()) return jsonError("accounts_disabled", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  if (!signupLimiter.hit(clientIp(req))) return jsonError("rate_limited", 429);
  let body: { name?: unknown; email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError("bad_request", 400);
  }
  if (typeof body.email !== "string" || typeof body.password !== "string") return jsonError("bad_request", 400);
  const res = await registerUser({ name: typeof body.name === "string" ? body.name : undefined, email: body.email, password: body.password });
  if ("error" in res) return jsonError(res.error, res.error === "email_taken" ? 409 : 400);
  return Response.json({ ok: true }, { status: 201 });
}
