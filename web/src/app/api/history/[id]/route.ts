import { withUser, jsonError } from "@/lib/account/api";
import { deleteFile, getFile, updateFile } from "@/lib/account/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = withUser(async (uid, _req, { params }: Ctx) => {
  const got = await getFile(uid, (await params).id);
  if (!got) return jsonError("not_found", 404);
  return new Response(new Uint8Array(got.bytes), {
    headers: {
      "content-type": got.file.mime,
      "cache-control": "private, no-store",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(got.file.name)}`,
      "x-content-type-options": "nosniff",
    },
  });
});

export const DELETE = withUser(async (uid, _req, { params }: Ctx) =>
  (await deleteFile(uid, (await params).id)) ? new Response(null, { status: 204 }) : jsonError("not_found", 404));

/** PATCH { name?, folderId?: string|null } */
export const PATCH = withUser(async (uid, req, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { name?: string; folderId?: string | null } | null;
  if (!body) return jsonError("bad_request", 400);
  return (await updateFile(uid, (await params).id, body)) ? Response.json({ ok: true }) : jsonError("not_found", 404);
});
