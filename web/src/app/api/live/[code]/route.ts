import { endSession, phoneStatus } from "@/lib/live/store";
import { fail, hostOf, noStore, secretOf } from "@/lib/live/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/** Phone (X-Live-Secret): is the session alive, and its limits. */
export async function GET(req: Request, { params }: Ctx) {
  const { code } = await params;
  const r = phoneStatus(code, secretOf(req));
  if ("error" in r) return fail(r.error);
  return Response.json(r, { headers: noStore });
}

/** Either side ends the session (X-Live-Host or X-Live-Secret); pages still held are deleted. */
export async function DELETE(req: Request, { params }: Ctx) {
  const { code } = await params;
  const host = hostOf(req), secret = secretOf(req);
  const finished = new URL(req.url).searchParams.has("finished");
  const ok = host ? endSession(code, { host }, finished ? "finished" : "closed") : endSession(code, { secret }, finished ? "finished" : "closed");
  return ok ? new Response(null, { status: 204 }) : fail("not_found");
}

/** navigator.sendBeacon (page closed) can only POST: `?end=1&h=…`. */
export async function POST(req: Request, ctx: Ctx) {
  if (!new URL(req.url).searchParams.has("end")) return fail("not_found");
  return DELETE(req, ctx);
}
