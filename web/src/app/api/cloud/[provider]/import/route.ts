import { withUser, jsonError } from "@/lib/account/api";
import { cloudEnabled, downloadFile, isProvider } from "@/lib/account/cloud";
import { maxUploadBytes } from "@/lib/proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { id } → the picked file's bytes (the browser then feeds a tool or saves it to "Meus arquivos"). */
export const POST = withUser(async (uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !body.id || body.id.length > 1000) return jsonError("bad_request", 400);
  const r = await downloadFile(uid, provider, body.id, maxUploadBytes());
  if (typeof r === "string") return jsonError(r, r === "not_connected" ? 409 : r === "too_large" ? 413 : 502);
  return new Response(r.bytes as BodyInit, {
    headers: {
      "content-type": r.mime,
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      "cache-control": "no-store",
    },
  });
});
