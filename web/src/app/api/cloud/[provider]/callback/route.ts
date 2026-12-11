import { cookies } from "next/headers";
import { currentUserId } from "@/auth";
import { jsonError } from "@/lib/account/api";
import { cloudEnabled, connect, isProvider } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const uid = await currentUserId();
  if (!uid) return jsonError("unauthorized", 401);
  const u = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get(`ilyp_cloud_${provider}`)?.value;
  jar.delete(`ilyp_cloud_${provider}`);
  const code = u.searchParams.get("code");
  if (!expected || u.searchParams.get("state") !== expected || !code) return jsonError("bad_state", 400);
  try {
    await connect(uid, provider, code, u.origin);
  } catch {
    return jsonError("upstream", 502);
  }
  return Response.redirect(new URL(`/files?connected=${provider}`, u.origin), 302);
}
