import { ping } from "@/lib/live/store";
import { fail, noStore, secretOf } from "@/lib/live/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Phone heartbeat (every ~10 s), optionally `{ "n": 2, "total": 3 }` while a batch is sending. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const body = (await req.json().catch(() => null)) as { n?: number; total?: number } | null;
  const progress = body && typeof body.n === "number" && typeof body.total === "number" ? { n: body.n, total: body.total } : undefined;
  const r = ping(code, secretOf(req), progress);
  if ("error" in r) return fail(r.error);
  return Response.json(r, { headers: noStore });
}
