import { accountsEnabled } from "@/lib/db";
import { jsonError } from "@/lib/account/api";
import { byToken, signRequest, statusOf } from "@/lib/account/signreq";
import { bodyTooLarge, clientIp, RateLimiter, sameOrigin } from "@/lib/account/security";
import { notifyOwnerSigned } from "@/lib/account/signmail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ token: string }> };
const limiter = new RateLimiter(20, 15 * 60_000);

/** Public (no account): what the signer needs to see. */
export async function GET(_req: Request, { params }: Ctx) {
  if (!accountsEnabled()) return jsonError("not_found", 404);
  const r = await byToken((await params).token);
  if (!r) return jsonError("not_found", 404);
  return Response.json({ fileName: r.fileName, status: statusOf(r), expiresAt: r.expiresAt.toISOString(), fields: r.fields }, { headers: { "cache-control": "no-store" } });
}

/** POST multipart: name (typed full name), signature (PNG) → 200 { ok } once; 409 already_signed, 410 expired. */
export async function POST(req: Request, { params }: Ctx) {
  if (!accountsEnabled()) return jsonError("not_found", 404);
  if (!sameOrigin(req)) return jsonError("csrf", 403);
  const ip = clientIp(req);
  if (!limiter.hit(ip)) return jsonError("rate_limited", 429);
  // typed name + signature PNG drawn on a canvas
  const big = bodyTooLarge(req, 5 * 1024 * 1024);
  if (big) return big;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError("bad_request", 400);
  }
  const sig = form.get("signature");
  const name = form.get("name");
  if (!(sig instanceof File) || typeof name !== "string") return jsonError("bad_request", 400);
  const res = await signRequest((await params).token, { name, png: new Uint8Array(await sig.arrayBuffer()), ip, userAgent: req.headers.get("user-agent") ?? undefined });
  if ("error" in res) {
    const status = { not_found: 404, expired: 410, already_signed: 409, bad_signature: 400, bad_name: 400 }[res.error];
    return jsonError(res.error, status);
  }
  // tell the owner (with the PDF) without making the signer wait on SMTP
  notifyOwnerSigned(res.requestId, { origin: new URL(req.url).origin }).catch((e) => console.error("[mail] signed notice:", e));
  return Response.json({ ok: true });
}
