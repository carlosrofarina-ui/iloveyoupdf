import { withUser, jsonError } from "@/lib/account/api";
import { cloudEnabled, isProvider, listDropbox } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?path=/folder → Dropbox folder entries for the in-site picker (Drive uses the Google Picker). */
export const GET = withUser(async (uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (provider !== "dropbox" || !isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const path = new URL(req.url).searchParams.get("path") ?? "";
  if (path && !path.startsWith("/")) return jsonError("bad_request", 400);
  const r = await listDropbox(uid, path);
  if (typeof r === "string") return jsonError(r, r === "not_connected" ? 409 : 502);
  return Response.json({ entries: r }, { headers: { "cache-control": "no-store" } });
});
