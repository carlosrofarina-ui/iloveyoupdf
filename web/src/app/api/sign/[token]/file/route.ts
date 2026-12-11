import { accountsEnabled } from "@/lib/db";
import { jsonError } from "@/lib/account/api";
import { byToken, originalPdf, statusOf } from "@/lib/account/signreq";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The original PDF, for the signer to read before signing (only while pending). */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!accountsEnabled()) return jsonError("not_found", 404);
  const r = await byToken((await params).token);
  if (!r) return jsonError("not_found", 404);
  if (statusOf(r) !== "pending") return jsonError(statusOf(r), 410);
  return new Response(new Uint8Array(await originalPdf(r.id)), { headers: { "content-type": "application/pdf", "cache-control": "private, no-store" } });
}
