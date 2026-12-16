import { addPage, clientIp, maxPageBytes, rateLimit } from "@/lib/live/store";
import { fail, noStore, secretOf } from "@/lib/live/http";
import { bodyTooLarge } from "@/lib/account/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Phone uploads one page: raw JPEG/PNG/WebP body, `X-Live-Secret`, and an optional `X-Page-Key`
 * (idempotency: a page resent after a dropped connection is not added twice).
 */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!rateLimit(`live-up:${clientIp(req)}`, 120, 60_000)) return fail("rate_limited");
  const big = bodyTooLarge(req, maxPageBytes());
  if (big) return big.status === 413 ? fail("too_large") : big;
  let data: Uint8Array;
  try {
    data = new Uint8Array(await req.arrayBuffer());
  } catch {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const r = addPage(code, secretOf(req), { type: req.headers.get("content-type") ?? "", data, key: req.headers.get("x-page-key") ?? undefined });
  if ("error" in r) return fail(r.error);
  return Response.json(r, { status: r.duplicate ? 200 : 201, headers: noStore });
}
