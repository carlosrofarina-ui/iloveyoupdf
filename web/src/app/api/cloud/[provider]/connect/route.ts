import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { withUser, jsonError } from "@/lib/account/api";
import { authorizeUrl, cloudEnabled, isProvider } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET → redirect to the provider's consent screen (404 unless its OAuth app is configured). */
export const GET = withUser(async (_uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const state = randomBytes(16).toString("base64url");
  const secure = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
  (await cookies()).set(`ilyp_cloud_${provider}`, state, { httpOnly: true, sameSite: "lax", secure, path: "/api/cloud", maxAge: 600 });
  return Response.redirect(authorizeUrl(provider, new URL(req.url).origin, state), 302);
});
