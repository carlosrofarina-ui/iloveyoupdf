import { withUser, jsonError } from "@/lib/account/api";
import { listFiles, listFolders, quotaBytes, saveFile, usage } from "@/lib/account/history";
import { connected, enabledProviders } from "@/lib/account/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?q=&folder=<id|none> → files, folders, usage, quota and cloud export options. */
export const GET = withUser(async (uid, req) => {
  const u = new URL(req.url);
  const [files, folders, used, cloud] = await Promise.all([
    listFiles(uid, { q: u.searchParams.get("q") ?? undefined, folder: u.searchParams.get("folder") ?? undefined }),
    listFolders(uid),
    usage(uid),
    connected(uid),
  ]);
  return Response.json({ files, folders, usage: used, quota: quotaBytes(), cloud: { enabled: enabledProviders(), connected: cloud } }, { headers: { "cache-control": "no-store" } });
});

/** POST multipart: file, tool?, folderId? → 201 { file }. */
export const POST = withUser(async (uid, req) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("bad_request", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return jsonError("no_file", 400);
  const folderId = form.get("folderId");
  const tool = form.get("tool");
  const res = await saveFile(uid, {
    name: file.name, mime: file.type, bytes: new Uint8Array(await file.arrayBuffer()),
    tool: typeof tool === "string" ? tool : null, folderId: typeof folderId === "string" && folderId ? folderId : null,
  });
  if (res.error === "quota_exceeded") return Response.json({ error: res.error, quota: quotaBytes() }, { status: 413 });
  if (res.error) return jsonError(res.error, res.error === "too_large" ? 413 : 404);
  return Response.json(res, { status: 201 });
});
