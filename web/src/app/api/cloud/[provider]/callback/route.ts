import { cookies } from "next/headers";
import { currentUserId } from "@/auth";
import { jsonError } from "@/lib/account/api";
import { cloudEnabled, connect, isProvider, safeNext } from "@/lib/account/cloud";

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
  const next = safeNext(jar.get("ilyp_cloud_next")?.value);
  jar.delete(`ilyp_cloud_${provider}`);
  jar.delete("ilyp_cloud_next");
  const back = (status: string) => {
    const to = new URL(next, u.origin);
    to.searchParams.set("cloud", `${status}:${provider}`);
    return Response.redirect(to, 302);
  };
  const code = u.searchParams.get("code");
  if (u.searchParams.get("error")) return back("denied");
  if (!expected || u.searchParams.get("state") !== expected || !code) return jsonError("bad_state", 400);
  try {
    await connect(uid, provider, code, u.origin);
  } catch {
    return back("failed");
  }
  return back("connected");
}
