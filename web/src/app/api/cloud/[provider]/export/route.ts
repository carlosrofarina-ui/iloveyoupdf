import { withUser, jsonError } from "@/lib/account/api";
import { cloudEnabled, isProvider, mimeOf, uploadFile } from "@/lib/account/cloud";
import { getFile } from "@/lib/account/history";
import { maxUploadBytes } from "@/lib/proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Saves a file to the user's Drive / Dropbox:
 * JSON { fileId } copies a "Meus arquivos" file; multipart { file } sends a tool result straight from the browser.
 * 409 not_connected → the client starts /connect.
 */
export const POST = withUser(async (uid, req, { params }: { params: Promise<{ provider: string }> }) => {
  const { provider } = await params;
  if (!isProvider(provider) || !cloudEnabled(provider)) return jsonError("not_found", 404);
  let file: { name: string; mime: string; bytes: Uint8Array };
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const f = form?.get("file");
    if (!(f instanceof File) || !f.size) return jsonError("no_file", 400);
    if (f.size > maxUploadBytes()) return jsonError("too_large", 413);
    const name = f.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || "arquivo";
    file = { name, mime: f.type || mimeOf(name), bytes: new Uint8Array(await f.arrayBuffer()) };
  } else {
    const body = (await req.json().catch(() => null)) as { fileId?: unknown } | null;
    if (typeof body?.fileId !== "string") return jsonError("bad_request", 400);
    const got = await getFile(uid, body.fileId);
    if (!got) return jsonError("not_found", 404);
    file = { name: got.file.name, mime: got.file.mime, bytes: new Uint8Array(got.bytes) };
  }
  const r = await uploadFile(uid, provider, file);
  return r === "ok" ? Response.json({ ok: true }) : jsonError(r, r === "not_connected" ? 409 : 502);
});
