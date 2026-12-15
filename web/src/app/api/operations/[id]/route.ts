import { withUser, jsonError } from "@/lib/account/api";
import { deleteOperation, getOperation, linkFile } from "@/lib/account/operations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = withUser(async (uid, _req, { params }: Ctx) => {
  const op = await getOperation(uid, (await params).id);
  return op ? Response.json({ operation: op }, { headers: { "cache-control": "no-store" } }) : jsonError("not_found", 404);
});

export const DELETE = withUser(async (uid, _req, { params }: Ctx) =>
  (await deleteOperation(uid, (await params).id)) ? new Response(null, { status: 204 }) : jsonError("not_found", 404));

/** PATCH { fileId } → links the operation to a file saved in "Meus arquivos". */
export const PATCH = withUser(async (uid, req, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { fileId?: unknown } | null;
  if (!body || typeof body.fileId !== "string") return jsonError("bad_request", 400);
  return (await linkFile(uid, (await params).id, body.fileId)) ? Response.json({ ok: true }) : jsonError("not_found", 404);
});
