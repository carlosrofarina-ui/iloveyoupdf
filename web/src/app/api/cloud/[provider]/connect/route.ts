import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { withUser, jsonError } from "@/lib/account/api";
import { authorizeUrl, cloudEnabled, isProvider, safeNext } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?next=/pt-BR/compress → redirect to the provider's consent screen (404 unless its OAuth app is configured). */
export const GET = withUser(async (_uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const u = new URL(req.url);
  const state = randomBytes(16).toString("base64url");
  const secure = u.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  const opts = { httpOnly: true, sameSite: "lax" as const, secure, path: "/api/cloud", maxAge: 600 };
  const jar = await cookies();
  jar.set(`ilyp_cloud_${provider}`, state, opts);
  jar.set("ilyp_cloud_next", safeNext(u.searchParams.get("next")), opts);
  return Response.redirect(authorizeUrl(provider, u.origin, state), 302);
});
