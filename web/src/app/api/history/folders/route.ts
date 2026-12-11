import { withUser, jsonError } from "@/lib/account/api";
import { createFolder, listFolders } from "@/lib/account/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withUser(async (uid) => Response.json({ folders: await listFolders(uid) }));

/** POST { name } → 201 { folder } (409 if the name exists). */
export const POST = withUser(async (uid, req) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  if (typeof body?.name !== "string" || !body.name.trim()) return jsonError("bad_request", 400);
  const folder = await createFolder(uid, body.name);
  return folder ? Response.json({ folder }, { status: 201 }) : jsonError("exists", 409);
});
