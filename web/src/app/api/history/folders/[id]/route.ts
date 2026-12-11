import { withUser, jsonError } from "@/lib/account/api";
import { deleteFolder } from "@/lib/account/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Deletes the folder; its files move to the root. */
export const DELETE = withUser(async (uid, _req, { params }: { params: Promise<{ id: string }> }) =>
  (await deleteFolder(uid, (await params).id)) ? new Response(null, { status: 204 }) : jsonError("not_found", 404));
