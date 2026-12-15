import { withUser, jsonError } from "@/lib/account/api";
import { clearOperations, listOperations, recordOperation, retentionDays } from "@/lib/account/operations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?page=N → one page of the operation history. */
export const GET = withUser(async (uid, req) => {
  const page = Number(new URL(req.url).searchParams.get("page") ?? 1);
  return Response.json({ ...(await listOperations(uid, page)), retentionDays: retentionDays() }, { headers: { "cache-control": "no-store" } });
});

/** POST { tool, fileNames, options, inputSize, outputSize, status } → 201 { operation }. */
export const POST = withUser(async (uid, req) => {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.tool !== "string") return jsonError("bad_request", 400);
  const operation = await recordOperation(uid, body);
  if (!operation) return jsonError("bad_request", 400);
  return Response.json({ operation }, { status: 201 });
});

/** DELETE → removes the whole history. */
export const DELETE = withUser(async (uid) => Response.json({ deleted: await clearOperations(uid) }));
