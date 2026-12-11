import { withUser, jsonError } from "@/lib/account/api";
import { cloudEnabled, exportFile, isProvider } from "@/lib/account/cloud";
import { getFile } from "@/lib/account/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { fileId } → copies a "Meus arquivos" file to the user's Drive / Dropbox. */
export const POST = withUser(async (uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  const body = (await req.json().catch(() => null)) as { fileId?: unknown } | null;
  if (typeof body?.fileId !== "string") return jsonError("bad_request", 400);
  const got = await getFile(uid, body.fileId);
  if (!got) return jsonError("not_found", 404);
  const r = await exportFile(uid, provider, { name: got.file.name, mime: got.file.mime, bytes: new Uint8Array(got.bytes) });
  return r === "ok" ? Response.json({ ok: true }) : jsonError(r, r === "not_connected" ? 409 : 502);
});
